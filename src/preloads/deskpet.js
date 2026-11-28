const { bootstrapPreload } = require('./shared/bootstrap');
const { DESKPET_KEYS, ROLE_API_NAMES } = require('./shared/roles');

bootstrapPreload({
    apiName: ROLE_API_NAMES.deskpet,
    allowedKeys: DESKPET_KEYS,
});
