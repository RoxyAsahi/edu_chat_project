const { createShellCatalog } = require('./catalogShell');
const { createSessionCatalog } = require('./catalogSession');
const { createContentCatalog } = require('./catalogContent');
const { createDeskpetMainCatalog, createDeskpetWindowCatalog } = require('./catalogDeskpet');

function createCatalog(ops) {
    return {
        ...createShellCatalog(ops),
        ...createSessionCatalog(ops),
        ...createContentCatalog(ops),
        ...createDeskpetMainCatalog(ops),
        ...createDeskpetWindowCatalog(ops),
    };
}

module.exports = {
    createCatalog,
    createShellCatalog,
    createSessionCatalog,
    createContentCatalog,
    createDeskpetMainCatalog,
    createDeskpetWindowCatalog,
};
