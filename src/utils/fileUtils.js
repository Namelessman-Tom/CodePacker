/**
 * src/utils/fileUtils.js
 * 文件操作通用工具函数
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
        // 注意：.docx .xlsx 等虽然也是二进制，但我们有专门的处理器，
        // 所以这里仅列出“无法处理且需要忽略内容”的二进制文件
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