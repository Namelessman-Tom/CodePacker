/**
 * worker.js
 * 核心调度器
 */

import ignore from 'https://esm.sh/ignore@5.3.1';
import { getExtension, readFileText, isBinaryFile } from './src/utils/fileUtils.js';
import { processDocx } from './src/processors/docxProcessor.js';
import { processText } from './src/processors/textProcessor.js';

let rawFileMap = new Map();
let rootTree = null;

self.onmessage = function(e) {
    const { type, payload } = e.data;
    try {
        switch (type) {
            case 'PARSE_FILES': buildFileTree(payload); break;
            case 'FILTER_SMART': handleSmartFilter(payload); break;
            case 'PACK_FILES': packFiles(payload); break;
        }
    } catch (err) {
        console.error(err);
        self.postMessage({ type: 'PACK_ERROR', payload: err.message });
    }
};

function buildFileTree(fileList) {
    rawFileMap.clear();
    const root = { id: 'root', name: 'root', type: 'directory', path: '', children: [], checked: true };

    for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        rawFileMap.set(file.webkitRelativePath, file);
        const parts = file.webkitRelativePath.split('/');
        let currentNode = root;

        for (let j = 0; j < parts.length; j++) {
            const part = parts[j];
            const isLast = j === parts.length - 1;
            const currentPath = parts.slice(0, j + 1).join('/');

            let child = currentNode.children.find(c => c.name === part);
            if (!child) {
                child = {
                    id: currentPath, name: part, path: currentPath,
                    type: isLast ? 'file' : 'directory',
                    children: isLast ? null : [], checked: true,
                    size: isLast ? file.size : 0,
                    extension: isLast ? getExtension(part) : ''
                };
                currentNode.children.push(child);
                currentNode.children.sort((a, b) => {
                    if (a.type === b.type) return a.name.localeCompare(b.name);
                    return a.type === 'directory' ? -1 : 1;
                });
            }
            currentNode = child;
        }
    }
    rootTree = root.children;
    self.postMessage({ type: 'TREE_GENERATED', payload: rootTree });
}

async function handleSmartFilter({ customPatterns } = {}) {
    // 复用之前的逻辑，唯一区别是 getExtension 等工具函数现在是 import 的
    self.postMessage({ type: 'LOG', payload: 'Analyzing patterns...' });
    const ig = ignore();

    ig.add([
        '.git', '.DS_Store', 'node_modules', 
        'dist', 'build', 'out', 'target', 'bin',
        'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
        '*.log', '*.class', '*.jar', '*.exe', '*.dll',
        '*.png', '*.jpg', '*.jpeg', '*.gif', '*.svg', '*.ico', '*.mp4',
        '__pycache__', '.venv', 'venv', '.idea', '.vscode'
    ]);

    if (customPatterns && typeof customPatterns === 'string') ig.add(customPatterns);

    let rootDirName = '';
    const firstPath = rawFileMap.keys().next().value;
    if (firstPath) {
        rootDirName = firstPath.split('/')[0];
        const gitignoreFile = rawFileMap.get(`${rootDirName}/.gitignore`);
        if (gitignoreFile) {
            try {
                const text = await readFileText(gitignoreFile);
                ig.add(text);
                self.postMessage({ type: 'LOG', payload: 'Loaded .gitignore' });
            } catch (err) {}
        }
    }

    const keepPaths = [];
    for (const [path, file] of rawFileMap) {
        const relativePath = path.substring(rootDirName.length + 1);
        if (relativePath === '' || relativePath === '.gitignore') continue;
        if (!ig.ignores(relativePath)) keepPaths.push(path);
    }
    self.postMessage({ type: 'SMART_FILTER_DONE', payload: keepPaths });
}

/**
 * 核心打包逻辑 - 路由分发版
 */
async function packFiles(filePaths) {
    const totalFiles = filePaths.length;
    let processedCount = 0;
    let markdownOutput = '';
    
    const stats = {
        totalFiles: 0,
        totalLines: 0,
        extensionCounts: {},
        extensionLines: {}
    };

    let rootDirName = filePaths.length > 0 ? filePaths[0].split('/')[0] : 'Project';
    markdownOutput += `# ${rootDirName} Code Bundle\n\n`;

    for (const path of filePaths) {
        const file = rawFileMap.get(path);
        if (!file) continue;

        const ext = getExtension(file.name);
        let result = null;

        try {
            // ================== 路由分发 ==================
            if (ext === '.docx') {
                result = await processDocx(file);
            } else if (isBinaryFile(file.name)) {
                result = { content: '> [Binary File Omitted]', lineCount: 0, skipped: true };
            } else {
                result = await processText(file);
            }
            // ============================================

            markdownOutput += `- \`${path}\`\n`;
            // 如果是 markdown/text/docx 内容，直接展示；如果是代码，加代码块
            // 为了统一，我们尽量加代码块，但对于 docx 转换出的文本，可以视情况
            // 这里为了 LLM 读取方便，统一包裹在 markdown code block 或 text block
            const lang = ext === '.docx' ? 'markdown' : (ext.replace('.', '') || 'text');
            
            markdownOutput += '```' + lang + '\n';
            markdownOutput += result.content + '\n';
            markdownOutput += '```\n\n';

            // 更新统计
            stats.totalFiles++;
            stats.totalLines += result.lineCount;
            stats.extensionCounts[ext] = (stats.extensionCounts[ext] || 0) + 1;
            stats.extensionLines[ext] = (stats.extensionLines[ext] || 0) + result.lineCount;

        } catch (err) {
            console.error(`Process error: ${path}`, err);
            markdownOutput += `- \`${path}\`\n> Error processing file\n\n`;
        }

        processedCount++;
        if (processedCount % 10 === 0 || processedCount === totalFiles) {
            self.postMessage({ type: 'PACK_PROGRESS', payload: Math.round((processedCount/totalFiles)*100) });
        }
    }

    self.postMessage({
        type: 'PACK_COMPLETE',
        payload: { markdown: markdownOutput, stats: stats }
    });
}