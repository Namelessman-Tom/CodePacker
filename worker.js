/**
 * worker.js
 */
import ignore from 'https://esm.sh/ignore@5.3.1';

let rawFileMap = new Map();
let rootTree = null;

self.onmessage = function(e) {
    const { type, payload } = e.data;
    try {
        switch (type) {
            case 'PARSE_FILES': buildFileTree(payload); break;
            case 'FILTER_SMART': handleSmartFilter(payload); break; // 传入 payload (含 customPatterns)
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

    // 2. 自定义忽略 (来自弹窗)
    if (customPatterns && typeof customPatterns === 'string') {
        ig.add(customPatterns);
        self.postMessage({ type: 'LOG', payload: 'Applied custom patterns' });
    }

    // 3. 项目 .gitignore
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

    // 4. 筛选
    const keepPaths = [];
    for (const [path, file] of rawFileMap) {
        const relativePath = path.substring(rootDirName.length + 1);
        if (relativePath === '' || relativePath === '.gitignore') continue;
        if (!ig.ignores(relativePath)) keepPaths.push(path);
    }
    self.postMessage({ type: 'SMART_FILTER_DONE', payload: keepPaths });
}

async function packFiles(filePaths) {
    const totalFiles = filePaths.length;
    let processedCount = 0;
    let markdownOutput = '';
    const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
    const stats = { totalFiles: 0, totalLines: 0, extensionCounts: {}, extensionLines: {} };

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

            if (file.size > MAX_FILE_SIZE) content = `> [File Skipped] Too large`;
            else if (isBinary) content = `> [Binary File Omitted]`;
            else {
                content = await readFileText(file);
                if (hasBinaryChars(content)) content = `> [Binary File Omitted]`;
                else lineCount = content.split(/\r\n|\r|\n/).length;
            }

            markdownOutput += `- \`${path}\`\n\`\`\`${ext.replace('.','') || 'text'}\n${content}\n\`\`\`\n\n`;
            
            stats.totalFiles++;
            stats.totalLines += lineCount;
            stats.extensionCounts[ext] = (stats.extensionCounts[ext] || 0) + 1;
            stats.extensionLines[ext] = (stats.extensionLines[ext] || 0) + lineCount;
        } catch (e) { markdownOutput += `- \`${path}\`\n> Error\n\n`; }

        processedCount++;
        if (processedCount % 10 === 0 || processedCount === totalFiles) {
            self.postMessage({ type: 'PACK_PROGRESS', payload: Math.round((processedCount/totalFiles)*100) });
        }
    }
    self.postMessage({ type: 'PACK_COMPLETE', payload: { markdown: markdownOutput, stats: stats } });
}

function readFileText(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsText(file);
    });
}
function getExtension(name) { const p = name.split('.'); return p.length>1 ? '.'+p.pop().toLowerCase() : 'no_ext'; }
function isBinaryFile(name) { return ['.png','.jpg','.jpeg','.gif','.ico','.svg','.pdf','.zip','.exe','.dll','.jar'].some(e=>name.toLowerCase().endsWith(e)); }
function hasBinaryChars(t) { for(let i=0;i<Math.min(t.length,1000);i++) if(t.charCodeAt(i)===0) return true; return false; }