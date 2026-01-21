# Code Packer - 本地代码打包与分析工具

**一个纯前端、高性能的工具，用于将本地项目文件夹打包成单一 Markdown 文件，专为大模型（LLM）上下文输入设计。**

[在线体验](https://www.namelessman.top/webapp/CodePacker/)
**隐私声明：网站不会采集或保存您选择的任何文件，所有数据均在您浏览器处理。**


![alt text](assests/README/image-2.png)

## 📖 项目简介

在与 ChatGPT、Claude 或 DeepSeek 等大语言模型交互时，我们经常需要上传整个项目的代码以获取更准确的建议。手动复制粘贴或一个个上传文件不仅效率低下，而且容易遗漏。

**Code Packer** 解决了这个问题。它完全在您的浏览器本地运行（无需上传服务器），能够解析文件夹结构，智能忽略无关文件（如 `node_modules`），甚至支持将需求文档（`.docx`）转换为 Markdown，最终生成一个结构清晰、统计详尽的 `.md` 文件。

## ✨ 核心特性

*   **🔒 隐私安全**: 100% 纯前端运行，所有文件处理均在本地浏览器完成，绝不上传任何代码至云端。
*   **⚡ 高性能架构**: 采用 **Web Worker** 多线程处理，即使面对数千个文件的项目，界面依然流畅响应。
*   **🧠 智能过滤**:
    *   自动解析根目录及子目录下的 `.gitignore` 规则。
    *   内置常见垃圾文件（`.log`, `dist` 等）和二进制文件过滤。
    *   **隐藏文件审查**：自动探测隐藏的配置文件（如 `.env`），并提供弹窗供用户确认是否包含。
*   **📄 文档支持**: 集成 `Mammoth.js`，支持将 **Word (.docx)** 文档自动解析为 Markdown 文本，让 LLM 既读得懂代码也读得懂文档。
*   **📊 可视化分析**: 打包完成后自动生成项目统计报表，包括代码行数、文件类型分布、各语言占比图表（ECharts 驱动）。
*   **⚙️ 高度定制**: 支持自定义排除规则，并可保存为预设（Local Storage），方便在不同项目间切换。

## 📸 功能预览

### 1. 智能选择与隐藏文件审查
自动识别项目中的隐藏配置，自动忽略与代码无关的文件，支持自定义配置，避免误打包敏感信息或垃圾文件。

![alt text](assests/README/image-5.png)

![alt text](assests/README/image-4.png)

![alt text](assests/README/image-1.png)

### 2. 统计仪表盘
打包完成后，直观展示项目的规模和组成。
![alt text](assests/README/image-3.png)

## 🚀 快速开始

由于本项目使用了 ES Modules 和 Web Workers，**不能**直接双击 `index.html` 打开（会报 CORS/跨域错误）。请通过本地服务器运行。

### 方式一：使用 Python (推荐)

如果您安装了 Python：

1.  克隆或下载本项目。
2.  在项目根目录下打开终端。
3.  运行命令：
    ```bash
    # Python 3
    python -m http.server 8000
    ```
4.  在浏览器访问 `http://localhost:8000`。

### 方式二：使用 Node.js / VS Code

*   **VS Code**: 安装 "Live Server" 插件，右键 `index.html` 选择 "Open with Live Server"。
*   **Node.js**: 使用 `http-server` 或 `serve` 包运行。

### 方式三：部署Web服务器
略

## 常用配置
```txt
*.xlsx
*.xls
*.doc
*.pptx
*.ppt
*.pdf
*.zip
mvnw
mvnw.cmd
```

非文本的二进制文件（如未列出的.gif、.wav、.ogg）会在打包产物中提示

## 🛠️ 技术栈

本项目遵循原生 Web 标准开发，无复杂的构建工具链，开箱即用。

*   **核心**: HTML5, CSS3 (Variables + Flex/Grid), JavaScript (ES Modules)
*   **并发处理**: Web Worker API
*   **图表库**: [Apache ECharts](https://echarts.apache.org/) (ESM CDN)
*   **文件解析**:
    * .gitignore 解析: `ignore` 库
    * Word 解析: `mammoth.js`

*   **样式**: 响应式设计，适配桌面与移动端。

## 📂 项目结构

```text
/
├── index.html              # 入口页面与 UI 结构
├── style.css               # 样式表
├── main.js                 # 主线程逻辑 (UI 交互, DOM 操作)
├── worker.js               # Worker 线程入口 (任务调度)
└── src/
    ├── processors/
    │   ├── docxProcessor.js    # Docx -> Markdown 转换逻辑
    │   └── textProcessor.js    # 文本/代码读取逻辑
    └── utils/
        └── fileUtils.js        # 文件操作工具函数
```

## 🗓️ 规划路线图 (Roadmap)

- [x] 基础文件夹读取与树形展示
- [x] 多线程文件读取与打包
- [x] ECharts 统计图表
- [x] 智能过滤 (.gitignore + 默认规则)
- [x] 支持 .docx 文档解析
- [x] 级联 .gitignore 支持与隐藏文件审查机制
- [ ] Java 项目深度解析 (生成 Mermaid UML 类图)
- [ ] Token 数量预估

## 🤝 贡献

欢迎提交 Issue 或 Pull Request！
