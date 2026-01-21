/**
 * worker.js
 */
import ignore from 'https://esm.sh/ignore@5.3.1';
import { getExtension, readFileText, isBinaryFile } from './src/utils/fileUtils.js';
import { processDocx } from './src/processors/docxProcessor.js';
import { processText } from './src/processors/textProcessor.js';

let rawFileMap = new Map();
let rootTree = null;

self.onmessage = function (e) {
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
    self.postMessage({ type: 'LOG', payload: 'Scanning ignores...' });

    let rootDirName = '';
    const firstPath = rawFileMap.keys().next().value;
    if (firstPath) rootDirName = firstPath.split('/')[0];

    // 1. Prepare Ignores
    const ignoreManagers = new Map();
    const rootIgnore = ignore();
    rootIgnore.add([
        '.git', '.DS_Store', 'node_modules',
        'dist', 'build', 'out', 'target', 'bin',
        'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
        '*.log', '*.class', '*.jar', '*.exe', '*.dll',
        '*.png', '*.jpg', '*.jpeg', '*.gif', '*.svg', '*.ico', '*.mp4',
        '__pycache__', '.venv', 'venv'
    ]);
    if (customPatterns) rootIgnore.add(customPatterns);
    ignoreManagers.set('', rootIgnore);

    // 2. Scan all .gitignores
    const gitignoreTasks = [];
    for (const [path, file] of rawFileMap) {
        if (path.endsWith('/.gitignore') || path === '.gitignore') {
            const relativePath = path.substring(rootDirName.length + 1);
            const dirPath = relativePath === '.gitignore' ? '' : relativePath.slice(0, -11);
            const normalizedDirPath = dirPath.endsWith('/') ? dirPath.slice(0, -1) : dirPath;
            gitignoreTasks.push(async () => {
                try {
                    const text = await readFileText(file);
                    if (!ignoreManagers.has(normalizedDirPath)) ignoreManagers.set(normalizedDirPath, ignore());
                    ignoreManagers.get(normalizedDirPath).add(text);
                } catch (e) { }
            });
        }
    }
    await Promise.all(gitignoreTasks.map(t => t()));

    // 3. Filter
    const keepPaths = [];
    const hiddenCandidatesSet = new Set();
    const HARD_HIDDEN = ['.git', '.DS_Store', '.svn', '.hg'];

    for (const [path, file] of rawFileMap) {
        const relativePath = path.substring(rootDirName.length + 1);
        if (!relativePath) continue;

        // 3.1 Check ignores
        let isIgnored = false;
        let currentPathParts = relativePath.split('/');
        for (let i = 0; i < currentPathParts.length; i++) {
            const dir = currentPathParts.slice(0, i).join('/');
            const manager = ignoreManagers.get(dir);
            if (manager) {
                const pathRelToDir = relativePath.substring(dir ? dir.length + 1 : 0);
                if (manager.ignores(pathRelToDir)) {
                    isIgnored = true;
                    break;
                }
            }
        }

        if (!isIgnored) {
            // 3.2 Check Hidden
            const hiddenPartIndex = currentPathParts.findIndex(part => part.startsWith('.') && part !== '.');
            if (hiddenPartIndex !== -1) {
                const hiddenPartName = currentPathParts[hiddenPartIndex];
                if (!HARD_HIDDEN.includes(hiddenPartName)) {
                    // Dedup by hidden root
                    const hiddenRelRoot = currentPathParts.slice(0, hiddenPartIndex + 1).join('/');
                    hiddenCandidatesSet.add(rootDirName + '/' + hiddenRelRoot);
                }
            } else {
                keepPaths.push(path);
            }
        }
    }

    self.postMessage({
        type: 'SMART_FILTER_DONE',
        payload: { keepPaths, hiddenCandidates: Array.from(hiddenCandidatesSet) }
    });
}

async function packFiles(filePaths) {
    const totalFiles = filePaths.length;
    let processedCount = 0;
    let markdownOutput = '';
    const stats = { totalFiles: 0, totalLines: 0, extensionCounts: {}, extensionLines: {} };
    let rootDirName = filePaths.length > 0 ? filePaths[0].split('/')[0] : 'Project';
    markdownOutput += `# ${rootDirName} Code Bundle\n\n`;

    for (const path of filePaths) {
        const file = rawFileMap.get(path);
        if (!file) continue;
        const ext = getExtension(file.name);
        let result = null;
        try {
            if (ext === '.docx') result = await processDocx(file);
            else if (isBinaryFile(file.name)) result = { content: '> [Binary Omitted]', lineCount: 0, skipped: true };
            else result = await processText(file);

            const lang = ext === '.docx' ? 'markdown' : (ext.replace('.', '') || 'text');
            markdownOutput += `- \`${path}\`\n\`\`\`${lang}\n${result.content}\n\`\`\`\n\n`;

            stats.totalFiles++;
            stats.totalLines += result.lineCount;
            stats.extensionCounts[ext] = (stats.extensionCounts[ext] || 0) + 1;
            stats.extensionLines[ext] = (stats.extensionLines[ext] || 0) + result.lineCount;
        } catch (e) { markdownOutput += `- \`${path}\`\n> Error\n\n`; }

        processedCount++;
        if (processedCount % 10 === 0 || processedCount === totalFiles) {
            self.postMessage({ type: 'PACK_PROGRESS', payload: Math.round((processedCount / totalFiles) * 100) });
        }
    }
    self.postMessage({ type: 'PACK_COMPLETE', payload: { markdown: markdownOutput, stats: stats } });
}