import * as vscode from 'vscode';
import { getProjectContext, formatProjectContext, ProjectContext } from './projectContext';

interface GeneratedPrompt {
    prompt: string;
    previewHtml: string;
    timestamp: number;
    context: ProjectContext;
}

interface APIResponse {
    technical_prompt: string;
    preview_html: string;
}

export class DesignerPanelProvider implements vscode.WebviewViewProvider {
    private _view?: vscode.WebviewView;
    private readonly STORAGE_KEY = 'ocdesigner.lastPrompt';

    constructor(private readonly context: vscode.ExtensionContext) {}

    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        _context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken
    ) {
        this._view = webviewView;

        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, 'media')
            ]
        };

        webviewView.webview.html = this.getHtmlContent(webviewView.webview);

        // Restore previous session
        this.restoreSession();

        webviewView.webview.onDidReceiveMessage(async (message) => {
            switch (message.type) {
                case 'analyzeImage':
                    await this.analyzeImage(message.imageData);
                    break;
                case 'copyPrompt':
                    await this.copyPrompt(message.prompt);
                    break;
                case 'clearSession':
                    this.clearSession();
                    break;
                case 'refreshPreview':
                    // Preview will auto-refresh via message passing
                    break;
            }
        });
    }

    private async analyzeImage(imageData: string): Promise<void> {
        try {
            const projectContext = await getProjectContext();
            const contextString = formatProjectContext(projectContext);

            this._view?.webview.postMessage({
                type: 'updateContext',
                context: contextString
            });

            this._view?.webview.postMessage({
                type: 'analyzing',
                status: true
            });

            const apiKey = await this.context.secrets.get('ocdesigner.apiKey');
            
            if (!apiKey) {
                const input = await vscode.window.showInputBox({
                    prompt: 'Enter your Sumopod API Key',
                    password: true,
                    placeHolder: 'sk-...'
                });

                if (!input) {
                    throw new Error('API key is required');
                }

                await this.context.secrets.store('ocdesigner.apiKey', input);
                await this.analyzeImage(imageData);
                return;
            }

            const systemPrompt = this.buildSystemPrompt(projectContext);
            const apiResponse = await this.callSumopodAPI(apiKey, imageData, systemPrompt);

            const result: GeneratedPrompt = {
                prompt: apiResponse.technical_prompt,
                previewHtml: apiResponse.preview_html,
                timestamp: Date.now(),
                context: projectContext
            };

            await this.context.workspaceState.update(this.STORAGE_KEY, result);

            this._view?.webview.postMessage({
                type: 'result',
                prompt: apiResponse.technical_prompt,
                previewHtml: apiResponse.preview_html
            });

            this._view?.webview.postMessage({
                type: 'analyzing',
                status: false
            });

        } catch (error: any) {
            vscode.window.showErrorMessage(`OCDesigner Error: ${error.message}`);
            this._view?.webview.postMessage({
                type: 'analyzing',
                status: false
            });
        }
    }

    private buildSystemPrompt(context: ProjectContext): string {
        const stackInfo = formatProjectContext(context);
        
        return `You are a Senior UI Architect. Analyze this image and the user's tech stack (${stackInfo}). 

Output a JSON response with TWO fields:

{
  "technical_prompt": "...",
  "preview_html": "..."
}

For technical_prompt:
1. Layout: Describe the grid/flex architecture with precise positioning.
2. ${context.styling.includes('Tailwind CSS') ? 'Tailwind Styling: Provide exact Tailwind classes for spacing, colors, typography, and responsive design.' : 'Styling: Describe CSS requirements for spacing, colors, and typography.'}
3. Component Mapping: Map UI elements to ${context.uiLibrary.length > 0 ? context.uiLibrary.join(' or ') : 'appropriate'} components.
4. Micro-Interactions: Specify hover states, transitions, and animation requirements.
5. Accessibility: Note ARIA labels and keyboard navigation needs.

For preview_html:
Create a single-file HTML that visually replicates the screenshot using Tailwind CSS CDN. Include:
- <!DOCTYPE html> with proper structure
- <script src="https://cdn.tailwindcss.com"></script> in the head
- Responsive design with proper spacing
- Match colors, typography, and layout from the image
- Add hover effects and transitions
- Use semantic HTML elements

CRITICAL: Output ONLY valid JSON. No markdown, no code blocks, just pure JSON.`;
    }

    private async callSumopodAPI(apiKey: string, imageData: string, systemPrompt: string): Promise<APIResponse> {
        const base64Image = imageData.split(',')[1];

        const response = await fetch('https://ai.sumopod.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: 'gemini/gemini-3-flash-preview',
                messages: [
                    {
                        role: 'system',
                        content: systemPrompt
                    },
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'image_url',
                                image_url: {
                                    url: `data:image/jpeg;base64,${base64Image}`
                                }
                            },
                            {
                                type: 'text',
                                text: 'Analyze this UI design and generate both a technical prompt and HTML preview.'
                            }
                        ]
                    }
                ],
                max_tokens: 4000,
                response_format: { type: 'json_object' }
            })
        });

        if (!response.ok) {
            throw new Error(`API request failed: ${response.statusText}`);
        }

        const data = await response.json() as {
            choices: Array<{
                message: {
                    content: string;
                };
            }>;
        };
        
        const content = data.choices[0].message.content;
        let parsed: APIResponse;
        
        try {
            parsed = JSON.parse(content) as APIResponse;
            
            // Validate response structure
            if (!parsed.technical_prompt || !parsed.preview_html) {
                throw new Error('Invalid API response structure');
            }
            
            // Ensure preview HTML has Tailwind CDN
            if (!parsed.preview_html.includes('cdn.tailwindcss.com')) {
                parsed.preview_html = parsed.preview_html.replace(
                    '</head>',
                    '<script src="https://cdn.tailwindcss.com"></script></head>'
                );
            }
            
        } catch (parseError) {
            // Fallback if JSON parsing fails
            parsed = {
                technical_prompt: content,
                preview_html: this.generateFallbackPreview()
            };
        }
        
        return parsed;
    }

    private generateFallbackPreview(): string {
        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <script src="https://cdn.tailwindcss.com"></script>
    <title>Preview</title>
</head>
<body class="bg-gray-50 flex items-center justify-center min-h-screen p-8">
    <div class="bg-white rounded-lg shadow-lg p-8 max-w-md text-center">
        <div class="text-6xl mb-4">🎨</div>
        <h1 class="text-2xl font-bold text-gray-800 mb-2">Preview Unavailable</h1>
        <p class="text-gray-600">The AI generated a technical prompt, but the preview couldn't be rendered. Check the Prompt tab for the full instructions.</p>
    </div>
</body>
</html>`;
    }

    public async clearSession() {
        await this.context.workspaceState.update(this.STORAGE_KEY, undefined);
        this._view?.webview.postMessage({ type: 'clearSession' });
        vscode.window.showInformationMessage('✨ New session started!');
    }

    private async copyPrompt(prompt: string) {
        await vscode.env.clipboard.writeText(prompt);
        vscode.window.showInformationMessage('🚀 Prompt copied! Ready to fly!');
    }

    private async restoreSession() {
        const saved = this.context.workspaceState.get<GeneratedPrompt>(this.STORAGE_KEY);
        if (saved && this._view) {
            const contextString = formatProjectContext(saved.context);
            this._view.webview.postMessage({
                type: 'restore',
                prompt: saved.prompt,
                previewHtml: saved.previewHtml,
                context: contextString
            });
        }
    }

    private getHtmlContent(webview: vscode.Webview): string {
        const scriptUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, 'media', 'main.js')
        );

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>OCDesigner AI</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: var(--vscode-font-family);
            color: var(--vscode-foreground);
            background: var(--vscode-editor-background);
            padding: 16px;
            overflow-x: hidden;
        }

        .header {
            margin-bottom: 20px;
        }

        .title {
            font-size: 20px;
            font-weight: 600;
            margin-bottom: 8px;
            background: linear-gradient(135deg, var(--vscode-textLink-foreground), var(--vscode-textLink-activeForeground));
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            background-clip: text;
        }

        .subtitle {
            font-size: 12px;
            opacity: 0.7;
        }

        .context-badges {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin: 16px 0;
            min-height: 28px;
        }

        .badge {
            padding: 4px 12px;
            border-radius: 12px;
            font-size: 11px;
            font-weight: 500;
            background: var(--vscode-badge-background);
            color: var(--vscode-badge-foreground);
            border: 1px solid var(--vscode-contrastBorder);
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
            animation: fadeIn 0.3s ease;
        }

        @keyframes fadeIn {
            from { opacity: 0; transform: translateY(-4px); }
            to { opacity: 1; transform: translateY(0); }
        }

        .dropzone {
            border: 2px dashed var(--vscode-input-border);
            border-radius: 12px;
            padding: 40px 20px;
            text-align: center;
            cursor: pointer;
            transition: all 0.3s ease;
            background: var(--vscode-input-background);
            position: relative;
            overflow: hidden;
        }

        .dropzone::before {
            content: '';
            position: absolute;
            inset: 0;
            background: linear-gradient(135deg, transparent, var(--vscode-textLink-foreground));
            opacity: 0;
            transition: opacity 0.3s ease;
        }

        .dropzone:hover::before,
        .dropzone.drag-over::before {
            opacity: 0.05;
        }

        .dropzone:hover {
            border-color: var(--vscode-textLink-foreground);
            transform: translateY(-2px);
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15);
        }

        .dropzone.drag-over {
            border-color: var(--vscode-textLink-activeForeground);
            background: var(--vscode-list-hoverBackground);
        }

        .dropzone-content {
            position: relative;
            z-index: 1;
        }

        .dropzone-icon {
            font-size: 48px;
            margin-bottom: 12px;
            opacity: 0.6;
        }

        .dropzone-text {
            font-size: 14px;
            margin-bottom: 8px;
        }

        .dropzone-hint {
            font-size: 12px;
            opacity: 0.6;
        }

        .output-container {
            margin-top: 24px;
            display: none;
        }

        .output-container.visible {
            display: block;
            animation: slideIn 0.4s ease;
        }

        @keyframes slideIn {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
        }

        .output-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 12px;
        }

        .tabs {
            display: flex;
            gap: 4px;
            border-bottom: 1px solid var(--vscode-panel-border);
            margin-bottom: 12px;
        }

        .tab {
            padding: 8px 16px;
            border: none;
            background: transparent;
            opacity: 0.6;
            cursor: pointer;
            font-size: 18px;
            border-bottom: 2px solid transparent;
            transition: all 0.2s ease;
        }

        .tab:hover {
            opacity: 0.8;
        }

        .tab.active {
            opacity: 1;
            border-bottom-color: var(--vscode-textLink-foreground);
        }

        .tab-content {
            display: none;
        }

        .tab-content.active {
            display: block;
        }

        .button-group {
            display: flex;
            gap: 8px;
        }

        .btn {
            padding: 6px 12px;
            border: none;
            border-radius: 6px;
            font-size: 16px;
            cursor: pointer;
            transition: all 0.2s ease;
            font-family: var(--vscode-font-family);
            line-height: 1;
        }

        .btn-primary {
            background: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
        }

        .btn-primary:hover {
            background: var(--vscode-button-hoverBackground);
            transform: translateY(-1px);
        }

        .btn-secondary {
            background: var(--vscode-button-secondaryBackground);
            color: var(--vscode-button-secondaryForeground);
        }

        .btn-secondary:hover {
            background: var(--vscode-button-secondaryHoverBackground);
        }

        .output-box {
            background: var(--vscode-textCodeBlock-background);
            border: 1px solid var(--vscode-panel-border);
            border-radius: 8px;
            padding: 16px;
            font-family: var(--vscode-editor-font-family);
            font-size: 13px;
            line-height: 1.6;
            white-space: pre-wrap;
            word-wrap: break-word;
            max-height: 500px;
            overflow-y: auto;
        }

        .preview-container {
            background: var(--vscode-editor-background);
            border: 1px solid var(--vscode-panel-border);
            border-radius: 8px;
            overflow: hidden;
            position: relative;
        }

        .preview-toolbar {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 8px 12px;
            background: var(--vscode-titleBar-inactiveBackground);
            border-bottom: 1px solid var(--vscode-panel-border);
        }

        .preview-label {
            font-size: 11px;
            opacity: 0.7;
        }

        .preview-iframe {
            width: 100%;
            height: 500px;
            border: none;
            background: white;
        }

        .loading {
            display: none;
            text-align: center;
            padding: 20px;
            font-size: 14px;
            opacity: 0.8;
        }

        .loading.visible {
            display: block;
        }

        .spinner {
            display: inline-block;
            width: 20px;
            height: 20px;
            border: 3px solid var(--vscode-input-border);
            border-top-color: var(--vscode-textLink-foreground);
            border-radius: 50%;
            animation: spin 0.8s linear infinite;
            margin-right: 8px;
            vertical-align: middle;
        }

        @keyframes spin {
            to { transform: rotate(360deg); }
        }

        input[type="file"] {
            display: none;
        }
    </style>
</head>
<body>
    <div class="header">
        <div class="title">✨ OCDesigner AI</div>
        <div class="subtitle">Transform designs into AI-ready prompts with live preview</div>
    </div>

    <div class="context-badges" id="contextBadges"></div>

    <div class="dropzone" id="dropzone">
        <div class="dropzone-content">
            <div class="dropzone-icon">🎨</div>
            <div class="dropzone-text">Drop your UI screenshot here</div>
            <div class="dropzone-hint">or click to browse</div>
        </div>
    </div>

    <input type="file" id="fileInput" accept="image/*">

    <div class="loading" id="loading">
        <span class="spinner"></span>
        Analyzing your design...
    </div>

    <div class="output-container" id="outputContainer">
        <div class="output-header">
            <div class="tabs">
                <button class="tab active" data-tab="prompt" title="Prompt">📜</button>
                <button class="tab" data-tab="preview" title="Preview">👁️</button>
            </div>
            <div class="button-group">
                <button class="btn btn-primary" id="copyBtn" title="Copy to clipboard">📋</button>
                <button class="btn btn-secondary" id="clearBtn" title="New session">🗑️</button>
            </div>
        </div>

        <div class="tab-content active" id="promptTab">
            <div class="output-box" id="outputBox"></div>
        </div>

        <div class="tab-content" id="previewTab">
            <div class="preview-container">
                <div class="preview-toolbar">
                    <span class="preview-label">Live Preview</span>
                    <button class="btn btn-secondary" id="refreshBtn" style="padding: 4px 8px; font-size: 14px;" title="Refresh preview">🔄</button>
                </div>
                <iframe id="previewFrame" class="preview-iframe" sandbox="allow-scripts"></iframe>
            </div>
        </div>
    </div>

    <script src="${scriptUri}"></script>
</body>
</html>`;
    }
}
