'use strict';

const { createStudyLogStore } = require('./studyLogStore');
const { createStudyDiaryProjector } = require('./studyDiaryProjector');
const { createStudyMemoryService } = require('./studyMemoryService');
const { createStudyToolRuntime } = require('./studyToolRuntime');
const { createChatOrchestrator } = require('./chatOrchestrator');
const { createLearnerProfileStore } = require('./learnerProfileStore');
const { createTopicMemoReader } = require('./topicMemoReader');
const { createStudyDreamConsolidator } = require('./studyDreamConsolidator');
const memoryThinkingTray = require('./memoryThinkingTray');

function createStudyServices(options = {}) {
    let fsrsProvider = typeof options.getFsrsCards === 'function' ? options.getFsrsCards : null;
    let dreamLlmProvider = typeof options.invokeDreamLlm === 'function' ? options.invokeDreamLlm : null;

    const getFsrsCards = async () => (fsrsProvider ? fsrsProvider() : []);
    const invokeDreamLlm = async (messages, params) => (dreamLlmProvider ? dreamLlmProvider(messages, params) : null);

    const studyLogStore = createStudyLogStore(options);
    const diaryProjector = createStudyDiaryProjector({
        ...options,
        studyLogStore,
    });
    const learnerProfileStore = createLearnerProfileStore(options);
    const topicMemoReader = createTopicMemoReader(options);
    const studyMemoryService = createStudyMemoryService({
        ...options,
        studyLogStore,
        diaryProjector,
        getFsrsCards,
    });
    const studyToolRuntime = createStudyToolRuntime({
        ...options,
        studyLogStore,
        diaryProjector,
    });
    const studyDreamConsolidator = createStudyDreamConsolidator({
        ...options,
        studyLogStore,
        diaryProjector,
        learnerProfileStore,
        getFsrsCards,
        invokeDreamLlm: (msgs, params) => (dreamLlmProvider ? invokeDreamLlm(msgs, params) : null),
    });
    const chatOrchestrator = createChatOrchestrator({
        ...options,
        studyLogStore,
        diaryProjector,
        studyMemoryService,
        studyToolRuntime,
        learnerProfileStore,
    });

    function setFsrsProvider(fn) {
        fsrsProvider = typeof fn === 'function' ? fn : null;
        studyMemoryService.setFsrsProvider(fsrsProvider);
    }

    function setDreamLlmProvider(fn) {
        dreamLlmProvider = typeof fn === 'function' ? fn : null;
    }

    return {
        chatOrchestrator,
        diaryProjector,
        learnerProfileStore,
        memoryThinkingTray,
        setDreamLlmProvider,
        setFsrsProvider,
        studyDreamConsolidator,
        studyLogStore,
        studyMemoryService,
        studyToolRuntime,
        topicMemoReader,
    };
}

module.exports = {
    createStudyServices,
};
