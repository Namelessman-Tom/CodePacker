/**
 * src/utils/fileUtils.js
 * 增加 isHiddenFile 方法
 */

export function readFileText(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsText(file);
    });
}

export function readFileArrayBuffer(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsArrayBuffer(file);
    });
}

export function getExtension(name) {
    const parts = name.split('.');
    return parts.length > 1 ? '.' + parts.pop().toLowerCase() : 'no_ext';
}

export function isBinaryFile(name) {
    const binaryExts = [
        '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg', '.webp',
        '.pdf', '.zip', '.exe', '.dll', '.jar', '.class',
        '.mp3', '.mp4', '.avi', '.mov'
    ];
    return binaryExts.some(ext => name.toLowerCase().endsWith(ext));
}

export function hasBinaryChars(text) {
    const checkLen = Math.min(text.length, 1000);
    for (let i = 0; i < checkLen; i++) {
        if (text.charCodeAt(i) === 0) return true;
    }
    return false;
}

/**
 * 判断是否为隐藏文件或文件夹 (以 . 开头)
 * 排除当前目录 . (虽然 webkitRelativePath 不会出现 .)
 */
export function isHidden(path) {
    // 匹配路径中包含 "/." 或者以 "." 开头的
    return /(^|\/)\.[^\/]/.test(path);
}