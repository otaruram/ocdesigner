import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

export interface ProjectContext {
    framework: string;
    styling: string[];
    uiLibrary: string[];
    icons: string[];
}

export async function getProjectContext(): Promise<ProjectContext> {
    const context: ProjectContext = {
        framework: 'Unknown',
        styling: [],
        uiLibrary: [],
        icons: []
    };

    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
        return context;
    }

    const rootPath = workspaceFolders[0].uri.fsPath;
    const packageJsonPath = path.join(rootPath, 'package.json');

    try {
        if (fs.existsSync(packageJsonPath)) {
            const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
            const allDeps = {
                ...packageJson.dependencies,
                ...packageJson.devDependencies
            };

            // Detect Framework
            if (allDeps['next']) {
                context.framework = 'Next.js';
            } else if (allDeps['vite']) {
                context.framework = 'Vite';
            } else if (allDeps['react']) {
                context.framework = 'React';
            } else if (allDeps['vue']) {
                context.framework = 'Vue';
            }

            // Detect Styling
            if (allDeps['tailwindcss']) {
                context.styling.push('Tailwind CSS');
            }
            if (allDeps['sass'] || allDeps['node-sass']) {
                context.styling.push('Sass');
            }
            if (allDeps['styled-components']) {
                context.styling.push('Styled Components');
            }

            // Detect UI Library
            if (allDeps['@radix-ui/react-dialog'] || fs.existsSync(path.join(rootPath, 'components', 'ui'))) {
                context.uiLibrary.push('Shadcn UI');
            }
            if (allDeps['@mui/material']) {
                context.uiLibrary.push('Material UI');
            }
            if (allDeps['antd']) {
                context.uiLibrary.push('Ant Design');
            }

            // Detect Icons
            if (allDeps['lucide-react']) {
                context.icons.push('Lucide React');
            }
            if (allDeps['react-icons']) {
                context.icons.push('React Icons');
            }
            if (allDeps['@heroicons/react']) {
                context.icons.push('Heroicons');
            }
        }
    } catch (error) {
        console.error('Error reading project context:', error);
    }

    return context;
}

export function formatProjectContext(context: ProjectContext): string {
    const parts: string[] = [];
    
    if (context.framework !== 'Unknown') {
        parts.push(`Framework: ${context.framework}`);
    }
    if (context.styling.length > 0) {
        parts.push(`Styling: ${context.styling.join(', ')}`);
    }
    if (context.uiLibrary.length > 0) {
        parts.push(`UI Library: ${context.uiLibrary.join(', ')}`);
    }
    if (context.icons.length > 0) {
        parts.push(`Icons: ${context.icons.join(', ')}`);
    }

    return parts.length > 0 ? parts.join(' | ') : 'No stack detected';
}
