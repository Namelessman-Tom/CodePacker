/**
 * src/processors/textProcessor.js
 * 处理普通代码文件和文本
 */

import { readFileText, hasBinaryChars } from '../utils/fileUtils.js';

export async function processText(file) {
    const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

    if (file.size > MAX_FILE_SIZE) {
        return {
            content: `> [File Skipped] Too large (${(file.size/1024/1024).toFixed(1)}MB)`,
            lineCount: 0,
            skipped: true
        };
    }

    const content = await readFileText(file);

    if (hasBinaryChars(content)) {
        return {
            content: `> [Binary File Omitted (Detected)]`,
            lineCount: 0,
            skipped: true
        };
    }

    return {
        content: content,
        lineCount: content.split(/\r\n|\r|\n/).length,
        type: 'code'
    };
}