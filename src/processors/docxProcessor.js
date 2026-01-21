/**
 * src/processors/docxProcessor.js
 * 处理 .docx 文件，将其转换为 Markdown
 */

import mammoth from 'https://esm.sh/mammoth@1.6.0';

export async function processDocx(file) {
    try {
        const arrayBuffer = await file.arrayBuffer();
        
        // mammoth 默认转 HTML，我们使用 convertToMarkdown (如果是 node版有，browser版通常只给 convertToHtml 或 extractRawText)
        // 为了通用性，我们先转 raw text 提取纯文本，或者转 html 再简易转 md
        // 鉴于 LLM 只需要文本上下文，extractRawText 是最快且最干净的。
        // 如果需要保留标题层级，可以用 convertToHtml 然后自己简单处理一下 h1-h6
        
        // 方案 A: 提取纯文本 (最稳健)
        // const result = await mammoth.extractRawText({ arrayBuffer: arrayBuffer });
        
        // 方案 B: 提取 HTML 并简单格式化 (为了更好的阅读体验)
        const result = await mammoth.convertToHtml({ arrayBuffer: arrayBuffer });
        
        let text = result.value; // The generated HTML
        const messages = result.messages; // Any messages, such as warnings during conversion
        
        // 简单的 HTML -> Markdown 转换 (仅处理段落和换行，适应 mammoth 的输出)
        // mammoth 输出通常是 <p>text</p> 
        text = text
            .replace(/<\/p>/g, '\n\n')
            .replace(/<p>/g, '')
            .replace(/<h1>/g, '# ')
            .replace(/<\/h1>/g, '\n')
            .replace(/<h2>/g, '## ')
            .replace(/<\/h2>/g, '\n')
            .replace(/<h3>/g, '### ')
            .replace(/<\/h3>/g, '\n')
            .replace(/<br \/>/g, '\n')
            .replace(/<strong>/g, '**')
            .replace(/<\/strong>/g, '**');
            
        // 移除其他标签
        text = text.replace(/<[^>]+>/g, '');
        
        // 解码实体 (简单处理)
        text = text
            .replace(/&nbsp;/g, ' ')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&');

        return {
            content: text.trim(),
            lineCount: text.split('\n').length, // 估算行数
            type: 'doc'
        };

    } catch (error) {
        console.warn('Docx parsing failed', error);
        return {
            content: `> [Error] Failed to parse .docx file: ${error.message}`,
            lineCount: 0,
            type: 'error'
        };
    }
}