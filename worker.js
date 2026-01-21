/**
 * worker.js
 * 核心调度器 - 支持级联 .gitignore 和隐藏文件探测
 */

import ignore from 'https://esm.sh/ignore@5.3.1';
import { getExtension, readFileText, isBinaryFile, isHidden } from './src/utils/fileUtils.js';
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

// ... (buildFileTree 保持不变，省略以节省空间) ...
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

/**
 * 智能筛选逻辑 - 级联 .gitignore + 隐藏文件探测
 */
async function handleSmartFilter({ customPatterns } = {}) {
    self.postMessage({ type: 'LOG', payload: 'Scanning ignores...' });

    // 1. 确定根目录名
    let rootDirName = '';
    const firstPath = rawFileMap.keys().next().value;
    if (firstPath) rootDirName = firstPath.split('/')[0];

    // 2. 准备 Ignore 管理器集合
    // Map<directoryPath, ignoreInstance>
    // key: 相对根目录的路径 (例如 "src/utils"，根目录为 "")
    const ignoreManagers = new Map();

    // 2.1 初始化根 Ignore (包含默认规则 + 自定义规则)
    const rootIgnore = ignore();
    rootIgnore.add([
        '.git', '.DS_Store', 'node_modules', 
        'dist', 'build', 'out', 'target', 'bin',
        'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
        '*.log', '*.class', '*.jar', '*.exe', '*.dll',
        '*.png', '*.jpg', '*.jpeg', '*.gif', '*.svg', '*.ico', '*.mp4',
        '__pycache__', '.venv', 'venv' // 移除 .idea .vscode，把它们交给隐藏文件逻辑处理
    ]);
    if (customPatterns) rootIgnore.add(customPatterns);
    ignoreManagers.set('', rootIgnore);

    // 2.2 扫描所有 .gitignore 文件
    const gitignoreTasks = [];
    for (const [path, file] of rawFileMap) {
        if (path.endsWith('/.gitignore') || path === '.gitignore') {
            // 计算相对目录路径。例如 "Project/src/.gitignore" -> "src"
            // 如果是 "Project/.gitignore" -> ""
            const relativePath = path.substring(rootDirName.length + 1);
            const dirPath = relativePath === '.gitignore' ? '' : relativePath.slice(0, -11); // 移除 /.gitignore
            
            // 稍后去掉末尾的 /
            const normalizedDirPath = dirPath.endsWith('/') ? dirPath.slice(0, -1) : dirPath;

            gitignoreTasks.push(async () => {
                try {
                    const text = await readFileText(file);
                    // 为该目录创建或获取 ignore 实例
                    if (!ignoreManagers.has(normalizedDirPath)) {
                        ignoreManagers.set(normalizedDirPath, ignore());
                    }
                    ignoreManagers.get(normalizedDirPath).add(text);
                } catch (e) { console.warn('Failed to read', path); }
            });
        }
    }
    await Promise.all(gitignoreTasks.map(t => t()));
    self.postMessage({ type: 'LOG', payload: `Loaded ${gitignoreTasks.length} .gitignore files` });

    // 3. 遍历文件进行筛选
    const keepPaths = [];
    const hiddenCandidates = []; // 收集被隐藏但可能需要包含的文件

    for (const [path, file] of rawFileMap) {
        const relativePath = path.substring(rootDirName.length + 1);
        if (!relativePath) continue; // 根文件夹本身

        // 3.1 级联检查 .gitignore
        let isIgnored = false;
        
        // 我们需要检查该文件路径上的所有层级是否匹配了对应的 .gitignore
        // 例如文件: src/services/api.js
        // 需检查: 
        // 1. rootIgnore (匹配 src/services/api.js)
        // 2. ignoreManagers['src'] (匹配 services/api.js)
        // 3. ignoreManagers['src/services'] (匹配 api.js)

        // 优化：为了性能，我们不拆分所有层级，而是遍历已存在的 ignoreManagers
        // 但为了正确性，必须按层级匹配。
        
        let currentPathParts = relativePath.split('/');
        // 检查每一层
        for (let i = 0; i < currentPathParts.length; i++) {
            // 当前层级的目录路径 (例如 "src")
            // 对于文件 src/a.js，在 i=0 时 dir="" (根)，在 i=1 时 dir="src"
            const dir = currentPathParts.slice(0, i).join('/');
            const manager = ignoreManagers.get(dir);
            
            if (manager) {
                // 相对于该 .gitignore 的路径
                const pathRelToDir = relativePath.substring(dir ? dir.length + 1 : 0);
                if (manager.ignores(pathRelToDir)) {
                    isIgnored = true;
                    break;
                }
            }
        }

        // 3.2 隐藏文件检查逻辑
        // 如果没有被 gitignore 忽略，再看是不是隐藏文件
        if (!isIgnored) {
            if (isHidden(relativePath)) {
                // 是隐藏文件。默认行为是不保留 (不加入 keepPaths)
                // 但我们要排除掉像 .git 这种系统级垃圾，不让它出现在“候选名单”里
                // 这里用一个硬编码列表来拦截“不需要询问用户的垃圾”
                const HARD_HIDDEN = ['.git/', '.DS_Store', '.svn/', '.hg/'];
                const isHardHidden = HARD_HIDDEN.some(h => relativePath.includes(h));

                if (!isHardHidden) {
                    // 加入候选名单，供用户 UI 确认
                    hiddenCandidates.push(path);
                }
            } else {
                // 既不是 ignore 也是不隐藏文件 -> 保留
                keepPaths.push(path);
            }
        }
    }

    self.postMessage({
        type: 'SMART_FILTER_DONE',
        payload: { keepPaths, hiddenCandidates }
    });
}

/**
 * 核心打包逻辑 (路由分发版 - 保持不变)
 */
async function packFiles(filePaths) {
    // ... (复用之前的 packFiles 代码) ...
    // 为完整性，这里简写，请使用上一轮输出的完整代码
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
            self.postMessage({ type: 'PACK_PROGRESS', payload: Math.round((processedCount/totalFiles)*100) });
        }
    }
    self.postMessage({ type: 'PACK_COMPLETE', payload: { markdown: markdownOutput, stats: stats } });
}