import * as echarts from 'echarts';

/**
 * Main Application Entry
 * 负责 UI 交互、Worker 通信和图表渲染调度
 */

// 状态管理
const state = {
    worker: null,
    isProcessing: false,
    fileTree: null, // 存储从 Worker 返回的树结构数据
};

// DOM 元素引用
const dom = {
    folderInput: document.getElementById('folderInput'),
    treeContainer: document.getElementById('treeContainer'),
    btnSelectAll: document.getElementById('btnSelectAll'),
    btnSelectNone: document.getElementById('btnSelectNone'),
    btnSmartSelect: document.getElementById('btnSmartSelect'),
    btnPack: document.getElementById('btnPack'),
    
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
    chartExtension: document.getElementById('chartExtension')
};

// 图表实例缓存
const chartInstances = new Map();

// 初始化
function init() {
    console.log('[Main] App Initializing...');
    
    // 1. 初始化 Web Worker
    if (window.Worker) {
        // type: module 允许 worker 内部使用 import (依赖浏览器支持)
        state.worker = new Worker('worker.js', { type: 'module' });
        state.worker.onmessage = handleWorkerMessage;
        state.worker.onerror = (e) => {
            console.error('Worker Error:', e);
            alert('后台处理线程出错，请刷新重试');
        };
    } else {
        alert('您的浏览器不支持 Web Worker，无法使用本工具。');
        return;
    }

    // 2. 绑定事件
    dom.folderInput.addEventListener('change', handleFileSelect);
    
    // 树形区域点击委托 (处理复选框点击)
    dom.treeContainer.addEventListener('click', (e) => {
        if (e.target.tagName === 'INPUT' && e.target.type === 'checkbox') {
            handleCheckboxChange(e.target);
        }
    });

    dom.btnSelectAll.addEventListener('click', () => toggleAll(true));
    dom.btnSelectNone.addEventListener('click', () => toggleAll(false));
    dom.btnSmartSelect.addEventListener('click', handleSmartSelect);
    dom.btnPack.addEventListener('click', handlePack);
    
    // 窗口调整时重绘图表
    window.addEventListener('resize', () => {
        chartInstances.forEach(chart => chart.resize());
    });
}

// ==========================================
// 消息处理 (Main <-> Worker)
// ==========================================

function handleWorkerMessage(e) {
    const { type, payload } = e.data;
    
    switch (type) {
        case 'LOG':
            console.log(`[Worker] ${payload}`);
            break;
        case 'TREE_GENERATED':
            state.fileTree = payload;
            renderTree(payload);
            enableControls();
            break;
        case 'SMART_FILTER_DONE':
            applySmartFilterResults(payload);
            break;
        case 'PACK_PROGRESS':
            updateProgress(payload);
            break;
        case 'PACK_COMPLETE':
            handlePackComplete(payload);
            break;
        case 'PACK_ERROR':
            alert('错误: ' + payload);
            resetPackState();
            break;
        default:
            console.warn('Unknown message type:', type);
    }
}

// ==========================================
// 文件选择与树渲染
// ==========================================

function handleFileSelect(e) {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    console.log(`[Main] Selected ${files.length} files`);
    dom.treeContainer.innerHTML = '<div class="empty-state">⏳ 正在解析目录结构，请稍候...</div>';
    
    // 发送给 Worker 处理
    state.worker.postMessage({
        type: 'PARSE_FILES',
        payload: files
    });
}

function renderTree(treeData) {
    dom.treeContainer.innerHTML = '';
    const rootUl = document.createElement('ul');
    rootUl.className = 'tree-root';
    
    treeData.forEach(node => {
        rootUl.appendChild(createTreeNode(node));
    });
    
    dom.treeContainer.appendChild(rootUl);
}

function createTreeNode(node) {
    const li = document.createElement('li');
    li.className = `tree-node ${node.type}`;
    li.dataset.path = node.path;

    // 行容器
    const row = document.createElement('div');
    row.className = 'node-row';

    // 箭头
    const toggle = document.createElement('span');
    toggle.className = 'toggle-icon';
    if (node.type === 'directory') {
        toggle.textContent = '▼';
        toggle.onclick = (e) => {
            e.stopPropagation();
            toggleNode(li, toggle);
        };
    } else {
        toggle.innerHTML = '&nbsp;';
    }
    
    // 复选框
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = node.checked;
    checkbox.dataset.path = node.path;

    // 图标
    const icon = document.createElement('span');
    icon.className = 'node-icon';
    icon.textContent = node.type === 'directory' ? '📁' : '📄';

    // 名称
    const name = document.createElement('span');
    name.className = 'node-name';
    name.textContent = node.name;
    if (node.type === 'directory') {
        name.onclick = () => toggleNode(li, toggle);
        name.style.cursor = 'pointer';
    }

    row.append(toggle, checkbox, icon, name);
    li.appendChild(row);

    // 子节点
    if (node.type === 'directory' && node.children) {
        const childUl = document.createElement('ul');
        childUl.className = 'tree-children';
        node.children.forEach(child => {
            childUl.appendChild(createTreeNode(child));
        });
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

// ==========================================
// 交互逻辑：复选框联动 & 按钮
// ==========================================

function handleCheckboxChange(targetCheckbox) {
    const isChecked = targetCheckbox.checked;
    const li = targetCheckbox.closest('li');

    // 1. 向下递归
    const childrenContainer = li.querySelector('.tree-children');
    if (childrenContainer) {
        const childCheckboxes = childrenContainer.querySelectorAll('input[type="checkbox"]');
        childCheckboxes.forEach(cb => {
            cb.checked = isChecked;
            cb.indeterminate = false;
        });
    }

    // 2. 向上递归
    updateParentState(li);
}

function updateParentState(currentLi) {
    const parentUl = currentLi.closest('.tree-children');
    if (!parentUl) return;

    const parentLi = parentUl.closest('li');
    if (!parentLi) return;

    const parentCheckbox = parentLi.querySelector('.node-row input[type="checkbox"]');
    const siblings = parentUl.querySelectorAll(':scope > li > .node-row input[type="checkbox"]');
    
    let allChecked = true;
    let noneChecked = true;

    siblings.forEach(cb => {
        if (!cb.checked) allChecked = false;
        if (cb.checked || cb.indeterminate) noneChecked = false;
    });

    if (allChecked) {
        parentCheckbox.checked = true;
        parentCheckbox.indeterminate = false;
    } else if (noneChecked) {
        parentCheckbox.checked = false;
        parentCheckbox.indeterminate = false;
    } else {
        parentCheckbox.checked = false;
        parentCheckbox.indeterminate = true;
    }

    updateParentState(parentLi);
}

function toggleAll(checked) {
    const checkboxes = dom.treeContainer.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach(cb => {
        cb.checked = checked;
        cb.indeterminate = false;
    });
}

function handleSmartSelect() {
    if (state.isProcessing) return;
    
    dom.btnSmartSelect.textContent = '⏳ 计算中...';
    dom.btnSmartSelect.disabled = true;
    state.worker.postMessage({ type: 'FILTER_SMART' });
}

function applySmartFilterResults(keepPaths) {
    console.log(`[Main] Smart filter keeping ${keepPaths.length} files`);
    toggleAll(false);

    const keepSet = new Set(keepPaths);
    const allCheckboxes = dom.treeContainer.querySelectorAll('input[type="checkbox"]');
    
    allCheckboxes.forEach(cb => {
        if (keepSet.has(cb.dataset.path)) {
            cb.checked = true;
        }
    });

    // 简单刷新文件夹状态 (倒序遍历)
    const allLis = Array.from(dom.treeContainer.querySelectorAll('li'));
    for (let i = allLis.length - 1; i >= 0; i--) {
        const li = allLis[i];
        if (li.classList.contains('directory')) {
            // 复用向上更新逻辑，这里手动触发一次 check
            const cb = li.querySelector('.node-row input');
            if(cb) {
                // 模拟触发一次自身检查逻辑(实际上 updateParentState 是向上的)
                // 这里我们需要根据子元素重新计算自身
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

    dom.btnSmartSelect.textContent = '✨ 智能选择';
    dom.btnSmartSelect.disabled = false;
}

// ==========================================
// 打包逻辑
// ==========================================

function handlePack() {
    if (state.isProcessing) return;

    // 收集勾选的文件
    const checkedFilePaths = [];
    const allFileCheckboxes = dom.treeContainer.querySelectorAll('li.file input[type="checkbox"]:checked');
    
    if (allFileCheckboxes.length === 0) {
        alert('请至少选择一个文件进行打包！');
        return;
    }

    allFileCheckboxes.forEach(cb => {
        checkedFilePaths.push(cb.dataset.path);
    });

    // UI 更新
    state.isProcessing = true;
    dom.btnPack.disabled = true;
    dom.statusComponent.classList.remove('hidden');
    dom.resultCard.classList.add('hidden');
    dom.statusText.textContent = '正在读取文件并打包...';
    dom.progressBar.value = 0;
    
    state.worker.postMessage({
        type: 'PACK_FILES',
        payload: checkedFilePaths
    });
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
    
    // 生成 Blob
    const blob = new Blob([result.markdown], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const sizeStr = (blob.size / 1024).toFixed(2) + ' KB';
    
    // 文件名
    let rootName = 'code-bundle';
    if (state.fileTree && state.fileTree.length > 0) {
        rootName = state.fileTree[0].path.split('/')[0] || 'project';
    }
    const filename = `${rootName}.md`;

    dom.resultFileName.textContent = filename;
    dom.resultFileSize.textContent = sizeStr;
    
    dom.btnDownload.onclick = () => {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
    };

    // 填充统计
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

// ==========================================
// 图表渲染 (ECharts)
// ==========================================

function renderCharts(stats) {
    // 排序并截取 Top 15
    const sortedExts = Object.keys(stats.extensionCounts)
        .sort((a, b) => stats.extensionCounts[b] - stats.extensionCounts[a]);
    
    const topExts = sortedExts.slice(0, 15);
    const countData = topExts.map(ext => stats.extensionCounts[ext]);
    const lineData = Object.keys(stats.extensionLines)
        .map(ext => ({ value: stats.extensionLines[ext], name: ext }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 10);

    // Chart 1: 文件类型分布
    initChart(dom.chartFileType, {
        title: { text: '文件类型 (Top 15)', left: 'center', top: 10 },
        tooltip: { trigger: 'axis' },
        grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
        xAxis: { type: 'category', data: topExts, axisLabel: { interval: 0, rotate: 45 } },
        yAxis: { type: 'value' },
        series: [{ data: countData, type: 'bar', itemStyle: { color: '#3b82f6' } }]
    });

    // Chart 2: 代码行数分布
    initChart(dom.chartFileLines, {
        title: { text: '代码行数占比', left: 'center', top: 10 },
        tooltip: { trigger: 'item' },
        series: [{
            type: 'pie',
            radius: ['40%', '70%'],
            itemStyle: { borderRadius: 5, borderColor: '#fff', borderWidth: 2 },
            data: lineData
        }]
    });

    // Chart 3: 平均行数
    const avgLines = topExts.map(ext => {
        const count = stats.extensionCounts[ext];
        const lines = stats.extensionLines[ext] || 0;
        return count ? Math.round(lines / count) : 0;
    });

    initChart(dom.chartExtension, {
        title: { text: '平均行数/文件', left: 'center', top: 10 },
        tooltip: { trigger: 'axis' },
        grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
        xAxis: { type: 'value' },
        yAxis: { type: 'category', data: topExts },
        series: [{ type: 'bar', data: avgLines, itemStyle: { color: '#10b981' } }]
    });
}

function initChart(domElement, option) {
    let chart = chartInstances.get(domElement);
    if (chart) chart.dispose();
    
    chart = echarts.init(domElement);
    chart.setOption(option);
    chartInstances.set(domElement, chart);
}

// 启动
document.addEventListener('DOMContentLoaded', init);