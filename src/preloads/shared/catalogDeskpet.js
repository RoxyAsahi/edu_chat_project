const {
    command,
    query,
    subscription,
} = require('./apiFactory');

function createDeskpetMainCatalog(ops) {
    return {
        deskpetGetStatus: query(() => ops.invoke('deskpet:get-status')),
        deskpetOpen: query(() => ops.invoke('deskpet:open')),
        deskpetHide: query(() => ops.invoke('deskpet:hide')),
        deskpetClose: query(() => ops.invoke('deskpet:close')),
        deskpetToggle: query(() => ops.invoke('deskpet:toggle')),
        deskpetTalk: query(() => ops.invoke('deskpet:talk')),
        deskpetUpdatePrefs: query((patch) => ops.invoke('deskpet:update-prefs', patch)),
        deskpetSetOutfit: query((payload) => ops.invoke('deskpet:set-outfit', payload)),
        deskpetListOutfits: query(() => ops.invoke('deskpet:list-outfits')),
        deskpetImportOutfit: query((payload) => ops.invoke('deskpet:import-outfit', payload)),
        deskpetDeleteOutfit: query((outfitId) => ops.invoke('deskpet:delete-outfit', outfitId)),
        deskpetSyncContext: query((ctx) => ops.invoke('deskpet:sync-context', ctx)),
        deskpetNotifyBubble: query((payload) => ops.invoke('deskpet:notify-bubble', payload)),
        onDeskpetStatusChanged: subscription(ops.subscribe('deskpet:status-changed', (_event, status) => status)),
        onDeskpetSendMessage: subscription(ops.subscribe('deskpet:send-message', (_event, payload) => payload)),
        onDeskpetOpenSettings: subscription(ops.subscribe('deskpet:open-settings', (_event, payload) => payload)),
        onDeskpetInterruptStream: subscription(ops.subscribe('deskpet:interrupt-stream', () => undefined)),
    };
}

function createDeskpetWindowCatalog(ops) {
    return {
        init: query(() => ops.invoke('deskpet:window-init')),
        sendMessage: query((payload) => ops.invoke('deskpet:send-message', payload)),
        reportHit: command((hit) => ops.send('deskpet:hit', Boolean(hit))),
        setInteractive: command((interactive) => ops.send('deskpet:interactive', Boolean(interactive))),
        dragStart: command((origin) => ops.send('deskpet:drag-start', origin)),
        dragEnd: command((report) => ops.send('deskpet:drag-end', report)),
        wheelResize: command((deltaY) => ops.send('deskpet:wheel-resize', deltaY)),
        reportFigure: command((report) => ops.send('deskpet:report-figure', report)),
        requestWalk: command((figure) => ops.send('deskpet:request-walk', figure)),
        stopWalk: command(() => ops.send('deskpet:stop-walk')),
        openContextMenu: command(() => ops.send('deskpet:context-menu')),
        focusMain: command(() => ops.send('deskpet:focus-main')),
        openSettings: command(() => ops.send('deskpet:open-settings-request')),
        interruptStream: command(() => ops.send('deskpet:interrupt-stream')),
        onCursor: subscription(ops.subscribe('deskpet:cursor', (_event, payload) => payload)),
        onPrefs: subscription(ops.subscribe('deskpet:prefs', (_event, prefs) => prefs)),
        onOutfit: subscription(ops.subscribe('deskpet:outfit', (_event, payload) => payload)),
        onContext: subscription(ops.subscribe('deskpet:context', (_event, ctx) => ctx)),
        onStream: subscription(ops.subscribe('deskpet:stream', (_event, payload) => payload)),
        onBubble: subscription(ops.subscribe('deskpet:bubble', (_event, payload) => payload)),
        onWalk: subscription(ops.subscribe('deskpet:walk', (_event, payload) => payload)),
        onLanded: subscription(ops.subscribe('deskpet:landed', () => undefined)),
        onVisibility: subscription(ops.subscribe('deskpet:visibility', (_event, payload) => payload)),
        onOpenComposer: subscription(ops.subscribe('deskpet:open-composer', (_event, payload) => payload)),
    };
}

module.exports = {
    createDeskpetMainCatalog,
    createDeskpetWindowCatalog,
};
