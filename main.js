import * as echarts from 'echarts';

// 状态管理
const state = {
    worker: null,
    isProcessing: false,
    fileTree: null,
    customPatterns: ''
};

// DOM 元素引用
const dom = {
    folderInput: document.getElementById('folderInput'),
    treeContainer: document.getElementById('treeContainer'),

    // Sidebar
    btnSelectAll: document.getElementById('btnSelectAll'),
    btnSelectNone: document.getElementById('btnSelectNone'),
    btnSmartSelect: document.getElementById('btnSmartSelect'),
    btnFilterSettings: document.getElementById('btnFilterSettings'),
    btnPack: document.getElementById('btnPack'),

    // Layout
    sidebar: document.getElementById('sidebar'),
    resizer: document.getElementById('resizer'),

    // Dashboard
    statusComponent: document.getElementById('statusComponent'),
    statusText: document.getElementById('statusText'),
    statusPercent: document.getElementById('statusPercent'),
    progressBar: document.getElementById('progressBar'),
    resultCard: document.getElementById('resultCard'),
    resultFileName: document.getElementById('resultFileName'),
    resultFileSize: document.getElementById('resultFileSize'),
    btnDownload: document.getElementById('btnDownload'),

    statFileCount: document.getElementById('statFileCount'),
    statLineCount: document.getElementById('statLineCount'),
    statTotalSize: document.getElementById('statTotalSize'),

    chartFileType: document.getElementById('chartFileType'),
    chartFileLines: document.getElementById('chartFileLines'),
    chartExtension: document.getElementById('chartExtension'),

    // Filter Modal
    filterModal: document.getElementById('filterModal'),
    filterInput: document.getElementById('filterInput'),
    btnCloseModal: document.getElementById('btnCloseModal'),
    btnApplyFilter: document.getElementById('btnApplyFilter'),
    presetSelect: document.getElementById('presetSelect'),
    btnOverwritePreset: document.getElementById('btnOverwritePreset'),
    btnSavePreset: document.getElementById('btnSavePreset'),
    btnDeletePreset: document.getElementById('btnDeletePreset'),

    // Hidden Files Modal
    hiddenFilesModal: document.getElementById('hiddenFilesModal'),
    hiddenFilesList: document.getElementById('hiddenFilesList'),
    btnCloseHidden: document.getElementById('btnCloseHidden'),
    btnConfirmHidden: document.getElementById('btnConfirmHidden'),
    btnHiddenSelectAll: document.getElementById('btnHiddenSelectAll'),
    btnHiddenSelectNone: document.getElementById('btnHiddenSelectNone')
};

const chartInstances = new Map();
const PRESET_STORAGE_KEY = 'codePacker_filter_presets';

function init() {
    if (window.Worker) {
        state.worker = new Worker('worker.js', { type: 'module' });
        state.worker.onmessage = handleWorkerMessage;
        state.worker.onerror = (e) => {
            console.error('Worker Error:', e);
            alert('后台处理线程出错，请刷新重试');
        };
    } else {
        alert('您的浏览器不支持 Web Worker');
        return;
    }

    bindEvents();
    initResizer();
    initFilterSettings();
}

function bindEvents() {
    dom.folderInput.addEventListener('change', handleFileSelect);

    dom.treeContainer.addEventListener('click', (e) => {
        if (e.target.tagName === 'INPUT' && e.target.type === 'checkbox') {
            handleCheckboxChange(e.target);
        }
    });

    dom.btnSelectAll.addEventListener('click', () => toggleAll(true));
    dom.btnSelectNone.addEventListener('click', () => toggleAll(false));
    dom.btnSmartSelect.addEventListener('click', handleSmartSelect);
    dom.btnPack.addEventListener('click', handlePack);

    // Modals
    dom.btnFilterSettings.addEventListener('click', () => dom.filterModal.classList.remove('hidden'));
    dom.btnCloseModal.addEventListener('click', () => dom.filterModal.classList.add('hidden'));
    dom.btnApplyFilter.addEventListener('click', () => {
        state.customPatterns = dom.filterInput.value;
        dom.filterModal.classList.add('hidden');
        if (!dom.btnSmartSelect.disabled) handleSmartSelect();
    });

    dom.btnCloseHidden.addEventListener('click', () => dom.hiddenFilesModal.classList.add('hidden'));
    dom.btnHiddenSelectAll.addEventListener('click', () => toggleHiddenList(true));
    dom.btnHiddenSelectNone.addEventListener('click', () => toggleHiddenList(false));
    dom.btnConfirmHidden.addEventListener('click', applyHiddenSelection);

    window.addEventListener('resize', () => {
        chartInstances.forEach(chart => chart.resize());
    });
}

function initResizer() {
    let isResizing = false;
    dom.resizer.addEventListener('mousedown', () => {
        isResizing = true;
        document.body.style.cursor = 'col-resize';
        dom.resizer.style.background = 'var(--primary-color)';
    });
    document.addEventListener('mousemove', (e) => {
        if (!isResizing) return;
        let newWidth = e.clientX;
        if (newWidth < 250) newWidth = 250;
        if (newWidth > 800) newWidth = 800;
        dom.sidebar.style.width = `${newWidth}px`;
    });
    document.addEventListener('mouseup', () => {
        if (isResizing) {
            isResizing = false;
            document.body.style.cursor = '';
            dom.resizer.style.background = '';
            chartInstances.forEach(chart => chart.resize());
        }
    });
}

function initFilterSettings() {
    loadPresetsToSelect();

    dom.presetSelect.addEventListener('change', (e) => {
        const name = e.target.value;
        const hasValue = !!name;
        dom.btnOverwritePreset.disabled = !hasValue;
        dom.btnDeletePreset.disabled = !hasValue;

        if (hasValue) {
            const presets = getPresets();
            if (presets[name]) dom.filterInput.value = presets[name];
        }
    });

    dom.btnOverwritePreset.addEventListener('click', () => {
        const name = dom.presetSelect.value;
        if (!name) return;
        if (confirm(`确定覆盖预设 "${name}" 吗？`)) {
            const presets = getPresets();
            presets[name] = dom.filterInput.value;
            savePresets(presets);
            alert('预设已更新');
        }
    });

    dom.btnSavePreset.addEventListener('click', () => {
        const name = prompt('请输入新预设名称:');
        if (!name) return;
        const presets = getPresets();
        if (presets[name] && !confirm(`预设 "${name}" 已存在，是否覆盖？`)) return;
        presets[name] = dom.filterInput.value;
        savePresets(presets);
        loadPresetsToSelect();
        dom.presetSelect.value = name;
        dom.presetSelect.dispatchEvent(new Event('change'));
    });

    dom.btnDeletePreset.addEventListener('click', () => {
        const name = dom.presetSelect.value;
        if (!name) return;
        if (confirm(`确定删除预设 "${name}" 吗？`)) {
            const presets = getPresets();
            delete presets[name];
            savePresets(presets);
            loadPresetsToSelect();
            dom.filterInput.value = '';
            dom.presetSelect.dispatchEvent(new Event('change'));
        }
    });
}

function getPresets() {
    try { return JSON.parse(localStorage.getItem(PRESET_STORAGE_KEY) || '{}'); } catch { return {}; }
}
function savePresets(p) { localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(p)); }
function loadPresetsToSelect() {
    const presets = getPresets();
    dom.presetSelect.innerHTML = '<option value="">-- 选择预设 --</option>';
    Object.keys(presets).forEach(name => {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        dom.presetSelect.appendChild(opt);
    });
}

function handleWorkerMessage(e) {
    const { type, payload } = e.data;
    switch (type) {
        case 'LOG': console.log(`[Worker] ${payload}`); break;
        case 'TREE_GENERATED':
            state.fileTree = payload;
            renderTree(payload);
            enableControls();
            break;
        case 'SMART_FILTER_DONE': applySmartFilterResults(payload); break;
        case 'PACK_PROGRESS': updateProgress(payload); break;
        case 'PACK_COMPLETE': handlePackComplete(payload); break;
        case 'PACK_ERROR':
            alert('错误: ' + payload);
            resetPackState();
            break;
    }
}

function handleFileSelect(e) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    dom.treeContainer.innerHTML = '<div class="empty-state">⏳ 正在解析目录结构...</div>';
    state.worker.postMessage({ type: 'PARSE_FILES', payload: files });
}

function handleSmartSelect() {
    if (state.isProcessing) return;
    dom.btnSmartSelect.textContent = '⏳ 计算中...';
    dom.btnSmartSelect.disabled = true;
    const customPatterns = state.customPatterns || dom.filterInput.value;
    state.worker.postMessage({ type: 'FILTER_SMART', payload: { customPatterns } });
}

function applySmartFilterResults({ keepPaths, hiddenCandidates }) {
    console.log(`[Main] Filtered: Keep ${keepPaths.length}, Hidden Candidates ${hiddenCandidates.length}`);
    toggleAll(false);

    const keepSet = new Set(keepPaths);
    dom.treeContainer.querySelectorAll('input[type="checkbox"]').forEach(cb => {
        if (keepSet.has(cb.dataset.path)) cb.checked = true;
    });
    refreshTreeStates();
    dom.btnSmartSelect.textContent = '✨ 智能选择';
    dom.btnSmartSelect.disabled = false;

    if (hiddenCandidates && hiddenCandidates.length > 0) {
        showHiddenReviewModal(hiddenCandidates);
    }
}

function showHiddenReviewModal(candidates) {
    dom.hiddenFilesList.innerHTML = '';
    candidates.sort();
    candidates.forEach(path => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = path;

        // 默认不勾选，除非是 .env
        input.checked = path.endsWith('.env');

        label.appendChild(input);
        const isLikelyFile = path.split('/').pop().includes('.');
        const icon = isLikelyFile ? '📄' : '📁';
        label.appendChild(document.createTextNode(` ${icon} ${path}`));
        dom.hiddenFilesList.appendChild(label);
    });
    dom.hiddenFilesModal.classList.remove('hidden');
}

function toggleHiddenList(checked) {
    dom.hiddenFilesList.querySelectorAll('input').forEach(cb => cb.checked = checked);
}

function applyHiddenSelection() {
    const selectedHiddenPaths = [];
    dom.hiddenFilesList.querySelectorAll('input:checked').forEach(cb => selectedHiddenPaths.push(cb.value));

    if (selectedHiddenPaths.length > 0) {
        const allCheckboxes = dom.treeContainer.querySelectorAll('input[type="checkbox"]');
        allCheckboxes.forEach(cb => {
            const filePath = cb.dataset.path;
            const isMatch = selectedHiddenPaths.some(root => filePath === root || filePath.startsWith(root + '/'));
            if (isMatch) cb.checked = true;
        });
        refreshTreeStates();
    }
    dom.hiddenFilesModal.classList.add('hidden');
}

function refreshTreeStates() {
    const allLis = Array.from(dom.treeContainer.querySelectorAll('li'));
    for (let i = allLis.length - 1; i >= 0; i--) {
        const li = allLis[i];
        if (li.classList.contains('directory')) {
            const cb = li.querySelector('.node-row input');
            if (cb) {
                const childUl = li.querySelector('.tree-children');
                if (childUl) {
                    const children = childUl.querySelectorAll(':scope > li > .node-row input');
                    let all = true, none = true;
                    children.forEach(c => {
                        if (!c.checked) all = false;
                        if (c.checked || c.indeterminate) none = false;
                    });
                    if (all && children.length > 0) { cb.checked = true; cb.indeterminate = false; }
                    else if (none) { cb.checked = false; cb.indeterminate = false; }
                    else { cb.checked = false; cb.indeterminate = true; }
                }
            }
        }
    }
}

function renderTree(treeData) {
    dom.treeContainer.innerHTML = '';
    const rootUl = document.createElement('ul');
    rootUl.className = 'tree-root';
    treeData.forEach(node => rootUl.appendChild(createTreeNode(node)));
    dom.treeContainer.appendChild(rootUl);
}

function createTreeNode(node) {
    const li = document.createElement('li');
    li.className = `tree-node ${node.type}`;
    li.dataset.path = node.path;
    const row = document.createElement('div');
    row.className = 'node-row';
    const toggle = document.createElement('span');
    toggle.className = 'toggle-icon';
    if (node.type === 'directory') {
        toggle.textContent = '▼';
        toggle.onclick = (e) => { e.stopPropagation(); toggleNode(li, toggle); };
    } else toggle.innerHTML = '&nbsp;';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = node.checked;
    checkbox.dataset.path = node.path;
    const icon = document.createElement('span');
    icon.className = 'node-icon';
    icon.textContent = node.type === 'directory' ? '📁' : '📄';
    const name = document.createElement('span');
    name.className = 'node-name';
    name.textContent = node.name;
    if (node.type === 'directory') {
        name.onclick = () => toggleNode(li, toggle);
        name.style.cursor = 'pointer';
    }
    row.append(toggle, checkbox, icon, name);
    li.appendChild(row);
    if (node.type === 'directory' && node.children) {
        const childUl = document.createElement('ul');
        childUl.className = 'tree-children';
        node.children.forEach(child => childUl.appendChild(createTreeNode(child)));
        li.appendChild(childUl);
    }
    return li;
}

function toggleNode(liElement, toggleIcon) {
    const childUl = liElement.querySelector('.tree-children');
    if (childUl) {
        const isHidden = childUl.style.display === 'none';
        childUl.style.display = isHidden ? 'block' : 'none';
        toggleIcon.textContent = isHidden ? '▼' : '▶';
        toggleIcon.style.transform = isHidden ? 'rotate(0deg)' : 'rotate(-90deg)';
    }
}

function enableControls() {
    dom.btnSelectAll.disabled = false;
    dom.btnSelectNone.disabled = false;
    dom.btnSmartSelect.disabled = false;
    dom.btnPack.disabled = false;
}

function handleCheckboxChange(target) {
    const isChecked = target.checked;
    const li = target.closest('li');
    const childrenContainer = li.querySelector('.tree-children');
    if (childrenContainer) {
        childrenContainer.querySelectorAll('input[type="checkbox"]').forEach(cb => {
            cb.checked = isChecked; cb.indeterminate = false;
        });
    }
    updateParentState(li);
}

function updateParentState(currentLi) {
    const parentUl = currentLi.closest('.tree-children');
    if (!parentUl) return;
    const parentLi = parentUl.closest('li');
    if (!parentLi) return;
    const parentCheckbox = parentLi.querySelector('.node-row input[type="checkbox"]');
    const siblings = parentUl.querySelectorAll(':scope > li > .node-row input[type="checkbox"]');
    let all = true, none = true;
    siblings.forEach(cb => { if (!cb.checked) all = false; if (cb.checked || cb.indeterminate) none = false; });
    if (all) { parentCheckbox.checked = true; parentCheckbox.indeterminate = false; }
    else if (none) { parentCheckbox.checked = false; parentCheckbox.indeterminate = false; }
    else { parentCheckbox.checked = false; parentCheckbox.indeterminate = true; }
    updateParentState(parentLi);
}

function toggleAll(checked) {
    dom.treeContainer.querySelectorAll('input[type="checkbox"]').forEach(cb => {
        cb.checked = checked; cb.indeterminate = false;
    });
}

function handlePack() {
    if (state.isProcessing) return;
    const checkedFilePaths = [];
    dom.treeContainer.querySelectorAll('li.file input[type="checkbox"]:checked').forEach(cb => {
        checkedFilePaths.push(cb.dataset.path);
    });
    if (checkedFilePaths.length === 0) { alert('请至少选择一个文件'); return; }
    state.isProcessing = true;
    dom.btnPack.disabled = true;
    dom.statusComponent.classList.remove('hidden');
    dom.resultCard.classList.add('hidden');
    dom.statusText.textContent = '正在读取文件并打包...';
    dom.progressBar.value = 0;
    state.worker.postMessage({ type: 'PACK_FILES', payload: checkedFilePaths });
}

function updateProgress(percent) {
    dom.progressBar.value = percent;
    dom.statusText.textContent = `处理中...`;
    dom.statusPercent.textContent = `${percent}%`;
}

function handlePackComplete(result) {
    state.isProcessing = false;
    dom.btnPack.disabled = false;
    dom.statusComponent.classList.add('hidden');
    dom.resultCard.classList.remove('hidden');
    const blob = new Blob([result.markdown], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const sizeStr = (blob.size / 1024).toFixed(2) + ' KB';
    let rootName = 'code-bundle';
    if (state.fileTree && state.fileTree.length > 0) {
        rootName = state.fileTree[0].path.split('/')[0] || 'project';
    }
    const now = new Date();
    const dateStr = now.getFullYear() +
        String(now.getMonth() + 1).padStart(2, '0') +
        String(now.getDate()).padStart(2, '0') + '_' +
        String(now.getHours()).padStart(2, '0') +
        String(now.getMinutes()).padStart(2, '0') +
        String(now.getSeconds()).padStart(2, '0');
    const filename = `${rootName}_${dateStr}.md`;
    dom.resultFileName.textContent = filename;
    dom.resultFileSize.textContent = sizeStr;
    dom.btnDownload.onclick = () => {
        const a = document.createElement('a');
        a.href = url; a.download = filename; a.click();
    };
    dom.statFileCount.textContent = result.stats.totalFiles;
    dom.statLineCount.textContent = result.stats.totalLines.toLocaleString();
    dom.statTotalSize.textContent = sizeStr;
    renderCharts(result.stats);
}

function resetPackState() {
    state.isProcessing = false;
    dom.btnPack.disabled = false;
    dom.statusComponent.classList.add('hidden');
}

function renderCharts(stats) {
    const sortedExts = Object.keys(stats.extensionCounts)
        .sort((a, b) => stats.extensionCounts[b] - stats.extensionCounts[a]);
    const topExts = sortedExts.slice(0, 15);
    const countData = topExts.map(ext => stats.extensionCounts[ext]);
    const lineData = Object.keys(stats.extensionLines)
        .map(ext => ({ value: stats.extensionLines[ext], name: ext }))
        .sort((a, b) => b.value - a.value).slice(0, 10);
    initChart(dom.chartFileType, {
        title: { text: '文件类型', left: 'center', top: 5 },
        tooltip: { trigger: 'axis' },
        grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
        xAxis: { type: 'category', data: topExts, axisLabel: { interval: 0, rotate: 45 } },
        yAxis: { type: 'value' },
        series: [{ data: countData, type: 'bar', itemStyle: { color: '#3b82f6' } }]
    });
    initChart(dom.chartFileLines, {
        title: { text: '行数占比', left: 'center', top: 5 },
        tooltip: { trigger: 'item' },
        series: [{ type: 'pie', radius: ['40%', '70%'], data: lineData }]
    });
    const avgLines = topExts.map(ext => {
        const count = stats.extensionCounts[ext];
        return count ? Math.round((stats.extensionLines[ext] || 0) / count) : 0;
    });
    initChart(dom.chartExtension, {
        title: { text: '平均行数', left: 'center', top: 5 },
        tooltip: { trigger: 'axis' },
        grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
        xAxis: { type: 'value' },
        yAxis: { type: 'category', data: topExts },
        series: [{ type: 'bar', data: avgLines, itemStyle: { color: '#10b981' } }]
    });
}

function initChart(domEl, option) {
    let chart = chartInstances.get(domEl);
    if (chart) chart.dispose();
    chart = echarts.init(domEl);
    chart.setOption(option);
    chartInstances.set(domEl, chart);
}

document.addEventListener('DOMContentLoaded', init);