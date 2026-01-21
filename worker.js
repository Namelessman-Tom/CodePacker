/**
 * worker.js
 * 负责繁重的文件解析、内容读取和打包计算
 */

// 直接引入 ignore 库 (ESM CDN)
import ignore from 'https://esm.sh/ignore@5.3.1';

// 缓存: Map<filepath, File>
let rawFileMap = new Map();
let rootTree = null;

self.onmessage = function(e) {
    const { type, payload } = e.data;
    // console.log(`[Worker] Received ${type}`);

    try {
        switch (type) {
            case 'PARSE_FILES':
                buildFileTree(payload);
                break;
            case 'FILTER_SMART':
                handleSmartFilter();
                break;
            case 'PACK_FILES':
                packFiles(payload);
                break;
        }
    } catch (err) {
        console.error(err);
        self.postMessage({ type: 'PACK_ERROR', payload: err.message });
    }
};

/**
 * 构建目录树结构
 */
function buildFileTree(fileList) {
    rawFileMap.clear();
    const root = {
        id: 'root', name: 'root', type: 'directory', path: '',
        children: [], checked: true
    };

    // 遍历 FileList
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
                    id: currentPath,
                    name: part,
                    path: currentPath,
                    type: isLast ? 'file' : 'directory',
                    children: isLast ? null : [],
                    checked: true,
                    size: isLast ? file.size : 0,
                    extension: isLast ? getExtension(part) : ''
                };
                currentNode.children.push(child);
                
                // 排序: 文件夹在前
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
 * 智能筛选逻辑
 */
async function handleSmartFilter() {
    self.postMessage({ type: 'LOG', payload: 'Analyzing patterns...' });

    const ig = ignore();

    // 1. 默认忽略
    ig.add([
        '.git', '.DS_Store', 'node_modules', 
        'dist', 'build', 'out', 'target', 'bin',
        'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
        '*.log', '*.class', '*.jar', '*.exe', '*.dll',
        '*.png', '*.jpg', '*.jpeg', '*.gif', '*.svg', '*.ico', '*.mp4',
        '__pycache__', '.venv', 'venv', '.idea', '.vscode'
    ]);

    // 2. 读取根目录 .gitignore
    let gitignoreFile = null;
    let rootDirName = '';
    
    const firstPath = rawFileMap.keys().next().value;
    if (firstPath) {
        rootDirName = firstPath.split('/')[0];
        gitignoreFile = rawFileMap.get(`${rootDirName}/.gitignore`);
    }

    if (gitignoreFile) {
        try {
            const text = await readFileText(gitignoreFile);
            ig.add(text);
            self.postMessage({ type: 'LOG', payload: 'Loaded .gitignore rules' });
        } catch (err) {
            console.warn('Failed to read .gitignore');
        }
    }

    // 3. 筛选
    const keepPaths = [];
    for (const [path, file] of rawFileMap) {
        // 移除根目录前缀以便 ignore 匹配
        const relativePath = path.substring(rootDirName.length + 1);
        if (relativePath === '' || relativePath === '.gitignore') continue;

        if (!ig.ignores(relativePath)) {
            keepPaths.push(path);
        }
    }

    self.postMessage({ type: 'SMART_FILTER_DONE', payload: keepPaths });
}

/**
 * 打包与统计核心逻辑
 */
async function packFiles(filePaths) {
    const totalFiles = filePaths.length;
    let processedCount = 0;
    let markdownOutput = '';
    const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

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

        try {
            const isBinary = isBinaryFile(file.name);
            const ext = getExtension(file.name);
            let content = '';
            let lineCount = 0;

            if (file.size > MAX_FILE_SIZE) {
                content = `> [File Skipped] Too large (${(file.size/1024/1024).toFixed(1)}MB)`;
            } else if (isBinary) {
                content = `> [Binary File Omitted]`;
            } else {
                content = await readFileText(file);
                if (hasBinaryChars(content)) {
                    content = `> [Binary File Omitted (Detected)]`;
                } else {
                    lineCount = content.split(/\r\n|\r|\n/).length;
                }
            }

            markdownOutput += `- \`${path}\`\n`;
            markdownOutput += '```' + (ext.replace('.', '') || 'text') + '\n';
            markdownOutput += content + '\n';
            markdownOutput += '```\n\n';

            // 更新统计
            stats.totalFiles++;
            stats.totalLines += lineCount;
            stats.extensionCounts[ext] = (stats.extensionCounts[ext] || 0) + 1;
            stats.extensionLines[ext] = (stats.extensionLines[ext] || 0) + lineCount;

        } catch (err) {
            console.error(`Read error: ${path}`, err);
            markdownOutput += `- \`${path}\`\n> Error reading file\n\n`;
        }

        processedCount++;
        // 每10个文件或最后更新一次进度
        if (processedCount % 10 === 0 || processedCount === totalFiles) {
            const percent = Math.round((processedCount / totalFiles) * 100);
            self.postMessage({ type: 'PACK_PROGRESS', payload: percent });
        }
    }

    self.postMessage({
        type: 'PACK_COMPLETE',
        payload: { markdown: markdownOutput, stats: stats }
    });
}

// Helpers
function readFileText(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsText(file);
    });
}

function getExtension(filename) {
    const parts = filename.split('.');
    return parts.length > 1 ? '.' + parts.pop().toLowerCase() : 'no_ext';
}

function isBinaryFile(filename) {
    const binaryExts = [
        '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg', '.webp',
        '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
        '.zip', '.tar', '.gz', '.7z', '.rar',
        '.exe', '.dll', '.so', '.dylib', '.class', '.jar',
        '.mp3', '.mp4', '.wav', '.avi', '.mov',
        '.ttf', '.woff', '.woff2', '.eot'
    ];
    return binaryExts.some(ext => filename.toLowerCase().endsWith(ext));
}

function hasBinaryChars(text) {
    const checkLen = Math.min(text.length, 1000);
    for (let i = 0; i < checkLen; i++) {
        if (text.charCodeAt(i) === 0) return true;
    }
    return false;
}