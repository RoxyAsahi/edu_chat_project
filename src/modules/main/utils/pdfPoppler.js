/**
 * pdf-poppler only ships binaries for Windows and macOS, and on any other
 * system its module calls process.exit(1) as soon as it is required, which
 * would close the whole app. Always load it through here.
 */

const SUPPORTED_PLATFORMS = Object.freeze(['win32', 'darwin']);
const UNSUPPORTED_CODE = 'PDF_POPPLER_UNSUPPORTED';
const UNSUPPORTED_MESSAGE = '当前系统暂不支持把 PDF 转成图片（缺少 Poppler 组件），只能读取 PDF 里的文字。';

function isPdfPopplerSupported(platform = process.platform) {
    return SUPPORTED_PLATFORMS.includes(platform);
}

/**
 * loadPdfPoppler({ platform, load }) -> the pdf-poppler module.
 * Throws an Error with code PDF_POPPLER_UNSUPPORTED on other systems instead of
 * letting the module end the process.
 */
function loadPdfPoppler({ platform = process.platform, load = () => require('pdf-poppler') } = {}) {
    if (!isPdfPopplerSupported(platform)) {
        const error = new Error(UNSUPPORTED_MESSAGE);
        error.code = UNSUPPORTED_CODE;
        throw error;
    }
    return load();
}

function isPdfPopplerUnsupportedError(error) {
    return error?.code === UNSUPPORTED_CODE;
}

module.exports = {
    isPdfPopplerSupported,
    loadPdfPoppler,
    isPdfPopplerUnsupportedError,
    UNSUPPORTED_MESSAGE,
};
