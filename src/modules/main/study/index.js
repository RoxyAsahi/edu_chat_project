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
    let conceptsProvider = typeof options.getConcepts === 'function' ? options.getConcepts : null;
    let dreamLlmProvider = typeof options.invokeDreamLlm === 'function' ? options.invokeDreamLlm : null;

    const getFsrsCards = async () => {
        if (!fsrsProvider) return [];
        const payload = await fsrsProvider();
        if (Array.isArray(payload)) return payload;
        return Array.isArray(payload?.cards) ? payload.cards : [];
    };
    const getConcepts = async () => {
        if (conceptsProvider) {
            const list = await conceptsProvider();
            return Array.isArray(list) ? list : [];
        }
        if (fsrsProvider) {
            const payload = await fsrsProvider();
            return Array.isArray(payload?.concepts) ? payload.concepts : [];
        }
        return [];
    };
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
        getConcepts,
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

    function setConceptsProvider(fn) {
        conceptsProvider = typeof fn === 'function' ? fn : null;
        studyMemoryService.setConceptsProvider(conceptsProvider);
    }

    function setDreamLlmProvider(fn) {
        dreamLlmProvider = typeof fn === 'function' ? fn : null;
    }

    return {
        chatOrchestrator,
        diaryProjector,
        learnerProfileStore,
        memoryThinkingTray,
        setConceptsProvider,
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
