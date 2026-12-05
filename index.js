'use strict';

const axios = require('axios');

// From Heatzy API: https://drive.google.com/drive/folders/0B9nVzuTl4YMOaXAzRnRhdXVma1k
// https://heatzy.com/blog/tout-sur-heatzy
const HEATZY_URL = 'https://euapi.gizwits.com/app/';
const HEATZY_APPLICATION_ID = 'c70a66ff039d41b4a220e198b0fcc8b3';

const REQUEST_TIMEOUT = 10000; // In ms
const TOKEN_EXPIRY_MARGIN = 60000; // Refresh the token 60s before it expires (in ms)
const MIN_INTERVAL = 10; // In s
const RETRY_DELAY = 5; // Delay before a new try while the state has never been retrieved because of a network error, e.g. network not ready at startup (in s)

// Modes returned by the API (keys), and numeric values expected by the API to set them
const MODES = {
    cft: 0, // Comfort mode
    eco: 1, // Eco mode
    fro: 2, // Frozen (Hors Gel) mode
    off: 3, // Off mode
};

// Some devices return the mode in Chinese
const CHINESE_MODES = {
    '舒适': 'cft',
    '经济': 'eco',
    '解冻': 'fro',
    '停止': 'off',
};

const REQUIRED_CONFIG = ['name', 'username', 'password', 'did'];

// Heatzy tokens, shared by all the devices of a same account. Key: username
const tokens = new Map();

let Service, Characteristic, HapStatusError, HAPStatus;

module.exports = (api) => {
    Service = api.hap.Service;
    Characteristic = api.hap.Characteristic;
    HapStatusError = api.hap.HapStatusError;
    HAPStatus = api.hap.HAPStatus;

    // The plugin identifier is inferred by Homebridge from package.json
    api.registerAccessory('HeatzyAsSwitch', SwitchAccessory);
};

function describeError(error) {
    if (error.response) {
        const message = error.response.data?.error_message;

        return 'HTTP ' + error.response.status + (message ? ' ' + message : '');
    }

    return error.code || error.message;
}

function validMode(mode, defaultMode) {
    return Object.prototype.hasOwnProperty.call(MODES, mode) ? mode : defaultMode;
}

class SwitchAccessory {
    constructor(log, config, api) {
        this.log = log;
        this.config = config;

        this.name = config.name;
        this.username = config.username;
        this.password = config.password;
        this.did = config.did;
        this.interval = Math.max(Number(config.interval) || 60, MIN_INTERVAL);
        this.trace = config.trace || false;
        this.switchOn = validMode(config.switchOn, 'cft');
        this.switchOff = validMode(config.switchOff, 'eco');

        this.state = null; // Last state of the device, as known on Heatzy servers
        this.updating = null; // Pending update of the state
        this.retryTimer = null;
        this.lastErrorIsNetwork = false; // True when the last request got no answer from Heatzy servers
        this.networkErrorLogged = false;

        this.informationService = new Service.AccessoryInformation()
            .setCharacteristic(Characteristic.Manufacturer, 'Heatzy')
            .setCharacteristic(Characteristic.Model, 'Heatzy Pilote V2')
            .setCharacteristic(Characteristic.SerialNumber, this.did || 'unknown');

        this.service = new Service.Switch(this.name);
        this.service
            .getCharacteristic(Characteristic.On)
            .onGet(this.getOnCharacteristicHandler.bind(this))
            .onSet(this.setOnCharacteristicHandler.bind(this));

        const missing = REQUIRED_CONFIG.filter((key) => !config[key]);

        if (missing.length > 0) {
            this.log.error('Missing required configuration: ' + missing.join(', ') + '. The device will not be controlled.');
            return;
        }

        this.updateState(); // Get the current state of the device, and update HomeKit
        this.timer = setInterval(this.updateState.bind(this), 1000 * this.interval);

        api.on('shutdown', () => {
            clearInterval(this.timer);
            clearTimeout(this.retryTimer);
        });

        this.log.info('Starting HeatzyAsSwitch...');
    }

    // While the state has never been retrieved, only the first network error is logged as an error:
    // the plugin tries again every few seconds, and the log would be flooded if the network stays down
    logError(message, error) {
        const isNetworkError = !error.response;

        if (isNetworkError && this.state === null && this.networkErrorLogged) {
            this.log.debug(message + describeError(error));
            return;
        }

        if (isNetworkError && this.state === null) {
            this.networkErrorLogged = true;
        }

        this.log.error(message + describeError(error));
    }

    debug(message) {
        if (this.trace) {
            this.log.info(message);
        } else {
            this.log.debug(message);
        }
    }

    async getToken() {
        const cached = tokens.get(this.username);

        if (cached?.token && cached.expireAt - TOKEN_EXPIRY_MARGIN > Date.now()) {
            return cached.token;
        }

        // Several devices of the same account may ask for a token at the same time: only one login
        if (cached?.pending) {
            return cached.pending;
        }

        const pending = this.login().finally(() => {
            const entry = tokens.get(this.username);

            if (entry) {
                delete entry.pending;
            }
        });

        tokens.set(this.username, { ...cached, pending });

        return pending;
    }

    async login() {
        try {
            const response = await axios({
                method: 'post',
                url: HEATZY_URL + 'login',
                timeout: REQUEST_TIMEOUT,
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-Gizwits-Application-Id': HEATZY_APPLICATION_ID,
                },
                data: {
                    username: this.username,
                    password: this.password,
                    lang: 'en',
                },
            });

            // The API returns a date in seconds, but javascript works in ms
            tokens.set(this.username, { token: response.data.token, expireAt: 1000 * response.data.expire_at });
            this.debug('Logged in Heatzy server.');

            return response.data.token;
        } catch (error) {
            this.logError('Unable to log in to Heatzy server: ', error);
            error.logged = true; // Avoid logging it again for each request waiting for the token
            throw error;
        }
    }

    async heatzyRequest(method, path, data) {
        const token = await this.getToken();

        try {
            return await axios({
                method,
                url: HEATZY_URL + path,
                timeout: REQUEST_TIMEOUT,
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-Gizwits-Application-Id': HEATZY_APPLICATION_ID,
                    'X-Gizwits-User-token': token,
                },
                data,
            });
        } catch (error) {
            // Token refused by the server: forget it, a new login will be done at next request
            if ([400, 401].includes(error.response?.status)) {
                tokens.delete(this.username);
            }

            throw error;
        }
    }

    // Return the state of the device as a boolean, or null if unavailable
    async getState() {
        try {
            const response = await this.heatzyRequest('get', 'devdata/' + this.did + '/latest');
            let currentMode = response.data.attr.mode;

            if (CHINESE_MODES[currentMode]) {
                currentMode = CHINESE_MODES[currentMode];
            }

            return currentMode === this.switchOn;
        } catch (error) {
            this.lastErrorIsNetwork = !error.response;

            if (!error.logged) {
                this.logError('Error when getting state: ', error);
            }

            return null;
        }
    }

    // Set the state of the device. Return true if successful
    async setState(state) {
        const mode = state ? this.switchOn : this.switchOff;

        try {
            // The API works with literal modes (in 2023), but the specification is to use a numeric value
            await this.heatzyRequest('post', 'control/' + this.did, { attrs: { mode: MODES[mode] } });

            return true;
        } catch (error) {
            if (!error.logged) {
                this.logError('Error when setting state: ', error);
            }

            return false;
        }
    }

    // Several callers (polling, retry, HomeKit) may ask for an update at the same time: only one request
    updateState() {
        if (!this.updating) {
            this.updating = this.refreshState().finally(() => {
                this.updating = null;
            });
        }

        return this.updating;
    }

    async refreshState() {
        const state = await this.getState();

        // State never retrieved because Heatzy servers could not be reached (e.g. network not ready at startup):
        // try again soon, without waiting for the interval. Other errors (e.g. wrong password) wait for the polling
        if (state === null && this.state === null) {
            if (this.lastErrorIsNetwork) {
                this.scheduleRetry();
            }

            return;
        }

        if (this.state === null && this.networkErrorLogged) {
            this.log.info('Connected to Heatzy server.');
        }

        // Otherwise, if state is unavailable, keep the last known one: it will be updated at the next call
        if (state === null || state === this.state) {
            return;
        }

        if (this.state !== null) {
            this.debug('Switch state has changed from: ' + this.state + ' to ' + state);
        }

        this.state = state;
        this.service.updateCharacteristic(Characteristic.On, state);
    }

    scheduleRetry() {
        if (this.retryTimer) {
            return;
        }

        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            this.updateState();
        }, 1000 * RETRY_DELAY);
    }

    // HomeKit expects a fast answer: return the last known state (refreshed every `interval` seconds)
    // instead of calling the Heatzy servers on every request.
    async getOnCharacteristicHandler() {
        this.debug('HomeKit asked for state (true for on, false for off): ' + this.state);

        if (this.state === null) {
            this.updateState(); // Try again now, HomeKit will be notified as soon as the state is known
            this.log.error('State unavailable');
            throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
        }

        return this.state;
    }

    async setOnCharacteristicHandler(value) {
        if (!await this.setState(value)) {
            throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
        }

        // This only works when the new state is correctly reflected on Heatzy servers. It is not always the case.
        this.debug('HomeKit changed state to (true for on, false for off): ' + value);
        this.state = value;
    }

    getServices() {
        return [this.service, this.informationService];
    }
}
