(function() {
    const vscode = acquireVsCodeApi();
    
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('fileInput');
    const outputContainer = document.getElementById('outputContainer');
    const outputBox = document.getElementById('outputBox');
    const loading = document.getElementById('loading');
    const copyBtn = document.getElementById('copyBtn');
    const clearBtn = document.getElementById('clearBtn');
    const refreshBtn = document.getElementById('refreshBtn');
    const contextBadges = document.getElementById('contextBadges');
    const previewFrame = document.getElementById('previewFrame');
    const tabs = document.querySelectorAll('.tab');
    const tabContents = document.querySelectorAll('.tab-content');

    let currentPreviewHtml = '';

    // Tab switching
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const targetTab = tab.dataset.tab;
            
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            
            tabContents.forEach(content => {
                content.classList.remove('active');
            });
            
            if (targetTab === 'prompt') {
                document.getElementById('promptTab').classList.add('active');
            } else if (targetTab === 'preview') {
                document.getElementById('previewTab').classList.add('active');
            }
        });
    });

    // Dropzone click handler
    dropzone.addEventListener('click', () => {
        fileInput.click();
    });

    // File input change handler
    fileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file && file.type.startsWith('image/')) {
            handleImageFile(file);
        }
    });

    // Drag and drop handlers
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('drag-over');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('drag-over');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('drag-over');
        
        const file = e.dataTransfer.files[0];
        if (file && file.type.startsWith('image/')) {
            handleImageFile(file);
        }
    });

    // Handle image file
    function handleImageFile(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            vscode.postMessage({
                type: 'analyzeImage',
                imageData: e.target.result
            });
        };
        reader.readAsDataURL(file);
    }

    // Copy button handler
    copyBtn.addEventListener('click', () => {
        const prompt = outputBox.textContent;
        vscode.postMessage({
            type: 'copyPrompt',
            prompt: prompt
        });
    });

    // Clear button handler
    clearBtn.addEventListener('click', () => {
        vscode.postMessage({
            type: 'clearSession'
        });
    });

    // Refresh preview handler
    refreshBtn.addEventListener('click', () => {
        if (currentPreviewHtml) {
            renderPreview(currentPreviewHtml);
        }
    });

    // Render preview in iframe
    function renderPreview(html) {
        currentPreviewHtml = html;
        previewFrame.srcdoc = html;
    }

    // Message handler from extension
    window.addEventListener('message', (event) => {
        const message = event.data;

        switch (message.type) {
            case 'updateContext':
                updateContextBadges(message.context);
                break;

            case 'analyzing':
                if (message.status) {
                    loading.classList.add('visible');
                    outputContainer.classList.remove('visible');
                } else {
                    loading.classList.remove('visible');
                }
                break;

            case 'result':
                outputBox.textContent = message.prompt;
                if (message.previewHtml) {
                    renderPreview(message.previewHtml);
                }
                outputContainer.classList.add('visible');
                break;

            case 'clearSession':
                outputBox.textContent = '';
                currentPreviewHtml = '';
                previewFrame.srcdoc = '';
                outputContainer.classList.remove('visible');
                fileInput.value = '';
                // Reset to prompt tab
                tabs.forEach(t => t.classList.remove('active'));
                tabs[0].classList.add('active');
                tabContents.forEach(c => c.classList.remove('active'));
                tabContents[0].classList.add('active');
                break;

            case 'restore':
                outputBox.textContent = message.prompt;
                if (message.previewHtml) {
                    renderPreview(message.previewHtml);
                }
                outputContainer.classList.add('visible');
                updateContextBadges(message.context);
                break;
        }
    });

    function updateContextBadges(contextString) {
        if (!contextString || contextString === 'No stack detected') {
            contextBadges.innerHTML = '<div class="badge">🔍 Scanning project...</div>';
            return;
        }

        const parts = contextString.split(' | ');
        contextBadges.innerHTML = parts.map(part => {
            const icon = getIconForContext(part);
            return `<div class="badge">${icon} ${part}</div>`;
        }).join('');
    }

    function getIconForContext(context) {
        if (context.includes('Next.js')) return '⚡';
        if (context.includes('Vite')) return '⚡';
        if (context.includes('React')) return '⚛️';
        if (context.includes('Vue')) return '💚';
        if (context.includes('Tailwind')) return '🎨';
        if (context.includes('Shadcn')) return '🎭';
        if (context.includes('Lucide')) return '🎯';
        return '📦';
    }
})();
