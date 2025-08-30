(function() {
  const vscode = acquireVsCodeApi();
  
  // State
  let messages = [];
  let context = { files: [], symbols: [] };
  let isLoading = false;
  let currentModel = 'Claude 3.5 Sonnet';
  let sessionId = null;
  
  // DOM elements
  const messagesContainer = document.getElementById('messages');
  const messageInput = document.getElementById('message-input');
  const sendButton = document.getElementById('send-button');
  const clearButton = document.getElementById('clear-chat');
  const toggleContextButton = document.getElementById('toggle-context');
  const contextPanel = document.getElementById('context-panel');
  const loadingIndicator = document.getElementById('loading-indicator');
  const contextFilesList = document.getElementById('context-files-list');
  const contextSymbolsList = document.getElementById('context-symbols-list');
  const currentModelElement = document.getElementById('current-model');
  
  // Initialize
  function init() {
    setupEventListeners();
    updateUI();
    messageInput.focus();
  }
  
  function setupEventListeners() {
    // Send message
    sendButton.addEventListener('click', sendMessage);
    messageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        sendMessage();
      }
    });
    
    // Auto-resize textarea
    messageInput.addEventListener('input', () => {
      messageInput.style.height = 'auto';
      messageInput.style.height = Math.min(messageInput.scrollHeight, 120) + 'px';
      updateSendButton();
    });
    
    // Clear chat
    clearButton.addEventListener('click', () => {
      vscode.postMessage({ type: 'clearChat' });
    });
    
    // Toggle context panel
    toggleContextButton.addEventListener('click', () => {
      contextPanel.classList.toggle('visible');
    });
    
    // Listen for messages from extension
    window.addEventListener('message', (event) => {
      const message = event.data;
      switch (message.type) {
        case 'update':
          messages = message.messages || [];
          context = message.context || { files: [], symbols: [] };
          isLoading = message.isLoading || false;
          currentModel = message.currentModel || 'Claude 3.5 Sonnet';
          sessionId = message.sessionId || null;
          updateUI();
          break;
      }
    });
  }
  
  function sendMessage() {
    const text = messageInput.value.trim();
    if (!text || isLoading) return;
    
    messageInput.value = '';
    messageInput.style.height = 'auto';
    updateSendButton();
    
    vscode.postMessage({
      type: 'sendMessage',
      text: text
    });
  }
  
  function updateSendButton() {
    const hasText = messageInput.value.trim().length > 0;
    sendButton.disabled = !hasText || isLoading;
  }
  
  function updateUI() {
    updateMessages();
    updateContext();
    updateLoadingState();
    updateSendButton();
    updateModelInfo();
  }

  function updateModelInfo() {
    if (currentModelElement) {
      currentModelElement.textContent = currentModel;
    }
  }
  
  function updateMessages() {
    messagesContainer.innerHTML = '';
    
    messages.forEach(message => {
      const messageElement = createMessageElement(message);
      messagesContainer.appendChild(messageElement);
    });
    
    // Auto-scroll to bottom
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }
  
  function createMessageElement(message) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${message.type}`;
    
    // Message header
    const headerDiv = document.createElement('div');
    headerDiv.className = 'message-header';
    
    const avatarDiv = document.createElement('div');
    avatarDiv.className = 'message-avatar';
    
    const iconSpan = document.createElement('span');
    iconSpan.className = 'codicon';
    
    switch (message.type) {
      case 'user':
        iconSpan.classList.add('codicon-person');
        break;
      case 'assistant':
        iconSpan.classList.add('codicon-robot');
        break;
      case 'system':
        iconSpan.classList.add('codicon-info');
        break;
      case 'error':
        iconSpan.classList.add('codicon-error');
        break;
    }
    
    avatarDiv.appendChild(iconSpan);
    
    const nameSpan = document.createElement('span');
    nameSpan.textContent = getMessageSenderName(message.type);
    
    const timeSpan = document.createElement('span');
    timeSpan.textContent = formatTime(new Date(message.timestamp));
    
    headerDiv.appendChild(avatarDiv);
    headerDiv.appendChild(nameSpan);
    headerDiv.appendChild(timeSpan);
    
    // Message content
    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    
    // Process content for code blocks and formatting
    const processedContent = processMessageContent(message.content);
    contentDiv.innerHTML = processedContent;
    
    messageDiv.appendChild(headerDiv);
    messageDiv.appendChild(contentDiv);
    
    // Add citations if present
    if (message.citations && message.citations.length > 0) {
      const citationsDiv = createCitationsElement(message.citations);
      messageDiv.appendChild(citationsDiv);
    }

    // Add metadata if present (for assistant messages)
    if (message.type === 'assistant' && message.metadata) {
      const metadataDiv = createMetadataElement(message.metadata);
      messageDiv.appendChild(metadataDiv);
    }
    
    return messageDiv;
  }
  
  function getMessageSenderName(type) {
    switch (type) {
      case 'user': return 'You';
      case 'assistant': return 'Forge';
      case 'system': return 'System';
      case 'error': return 'Error';
      default: return 'Unknown';
    }
  }
  
  function formatTime(date) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  
  function processMessageContent(content) {
    // Escape HTML
    let processed = content
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    
    // Process code blocks with syntax highlighting
    processed = processed.replace(/```(\w+)?\n([\s\S]*?)```/g, (match, lang, code) => {
      const language = lang || 'text';
      const highlightedCode = highlightCode(code.trim(), language);
      return `<pre><code class="language-${language}">${highlightedCode}</code></pre>`;
    });
    
    // Process inline code
    processed = processed.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
    
    // Process file citations [file:line]
    processed = processed.replace(/\[([^\]]+):(\d+)\]/g, (match, file, line) => {
      return `<a href="#" class="citation" onclick="openFile('${file}', ${line})">${file}:${line}</a>`;
    });
    
    // Process file references [file]
    processed = processed.replace(/\[([^\]]+\.[\w]+)\]/g, (match, file) => {
      return `<a href="#" class="citation" onclick="openFile('${file}')">${file}</a>`;
    });

    // Process bold text
    processed = processed.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    
    // Process italic text
    processed = processed.replace(/\*(.*?)\*/g, '<em>$1</em>');

    // Process lists
    processed = processed.replace(/^- (.+)$/gm, '<li>$1</li>');
    processed = processed.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');
    
    return processed;
  }

  function highlightCode(code, language) {
    // Basic syntax highlighting for common languages
    const keywords = {
      javascript: ['function', 'const', 'let', 'var', 'if', 'else', 'for', 'while', 'return', 'class', 'import', 'export'],
      typescript: ['function', 'const', 'let', 'var', 'if', 'else', 'for', 'while', 'return', 'class', 'import', 'export', 'interface', 'type'],
      python: ['def', 'class', 'if', 'else', 'elif', 'for', 'while', 'return', 'import', 'from', 'try', 'except'],
      java: ['public', 'private', 'class', 'interface', 'if', 'else', 'for', 'while', 'return', 'import', 'package'],
      css: ['color', 'background', 'margin', 'padding', 'border', 'display', 'position', 'width', 'height']
    };

    let highlighted = code;
    
    if (keywords[language]) {
      keywords[language].forEach(keyword => {
        const regex = new RegExp(`\\b${keyword}\\b`, 'g');
        highlighted = highlighted.replace(regex, `<span class="keyword">${keyword}</span>`);
      });
    }

    // Highlight strings
    highlighted = highlighted.replace(/(["'])((?:(?!\1)[^\\]|\\.)*)(\1)/g, '<span class="string">$1$2$3</span>');
    
    // Highlight comments
    highlighted = highlighted.replace(/(\/\/.*$|\/\*[\s\S]*?\*\/|#.*$)/gm, '<span class="comment">$1</span>');
    
    return highlighted;
  }
  
  function createCitationsElement(citations) {
    const citationsDiv = document.createElement('div');
    citationsDiv.className = 'citations';
    
    citations.forEach(citation => {
      const citationLink = document.createElement('a');
      citationLink.className = 'citation';
      citationLink.href = '#';
      citationLink.innerHTML = `
        <span class="codicon codicon-file-code"></span>
        ${citation.file}${citation.line ? ':' + citation.line : ''}
      `;
      citationLink.addEventListener('click', (e) => {
        e.preventDefault();
        openFile(citation.file, citation.line);
      });
      
      citationsDiv.appendChild(citationLink);
    });
    
    return citationsDiv;
  }

  function createMetadataElement(metadata) {
    const metadataDiv = document.createElement('div');
    metadataDiv.className = 'message-metadata';
    
    const items = [];
    
    if (metadata.tokens) {
      items.push(`${metadata.tokens.toLocaleString()} tokens`);
    }
    
    if (metadata.cost) {
      items.push(`$${metadata.cost.toFixed(4)}`);
    }
    
    if (metadata.duration) {
      items.push(`${(metadata.duration / 1000).toFixed(1)}s`);
    }
    
    if (metadata.model) {
      items.push(metadata.model);
    }
    
    if (items.length > 0) {
      metadataDiv.innerHTML = `
        <span class="codicon codicon-info"></span>
        ${items.join(' • ')}
      `;
    }
    
    return metadataDiv;
  }
  
  function updateContext() {
    updateContextFiles();
    updateContextSymbols();
    
    // Show/hide context panel based on content
    const hasContext = context.files.length > 0 || context.symbols.length > 0;
    if (hasContext && !contextPanel.classList.contains('visible')) {
      contextPanel.classList.add('visible');
    }
  }
  
  function updateContextFiles() {
    contextFilesList.innerHTML = '';
    
    if (context.files.length === 0) {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'context-item';
      emptyDiv.innerHTML = '<span class="codicon codicon-info"></span>No files in context';
      emptyDiv.style.opacity = '0.6';
      contextFilesList.appendChild(emptyDiv);
      return;
    }
    
    context.files.forEach(file => {
      const fileDiv = document.createElement('div');
      fileDiv.className = `context-item ${file.isActive ? 'active' : ''}`;
      fileDiv.innerHTML = `
        <span class="context-item-icon codicon codicon-file-code"></span>
        <span class="context-item-name">${file.name}</span>
        <span class="context-item-path">${getRelativePath(file.path)}</span>
      `;
      fileDiv.addEventListener('click', () => openFile(file.path));
      contextFilesList.appendChild(fileDiv);
    });
  }
  
  function updateContextSymbols() {
    contextSymbolsList.innerHTML = '';
    
    if (context.symbols.length === 0) {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'context-item';
      emptyDiv.innerHTML = '<span class="codicon codicon-info"></span>No symbols in context';
      emptyDiv.style.opacity = '0.6';
      contextSymbolsList.appendChild(emptyDiv);
      return;
    }
    
    context.symbols.forEach(symbol => {
      const symbolDiv = document.createElement('div');
      symbolDiv.className = 'context-item';
      
      const iconClass = getSymbolIcon(symbol.type);
      symbolDiv.innerHTML = `
        <span class="context-item-icon codicon ${iconClass}"></span>
        <span class="context-item-name">${symbol.name}</span>
        <span class="context-item-path">${getRelativePath(symbol.file)}:${symbol.line}</span>
      `;
      symbolDiv.addEventListener('click', () => openFile(symbol.file, symbol.line));
      contextSymbolsList.appendChild(symbolDiv);
    });
  }
  
  function getSymbolIcon(type) {
    switch (type) {
      case 'function': return 'codicon-symbol-method';
      case 'class': return 'codicon-symbol-class';
      case 'interface': return 'codicon-symbol-interface';
      case 'variable': return 'codicon-symbol-variable';
      case 'constant': return 'codicon-symbol-constant';
      case 'type': return 'codicon-symbol-type-parameter';
      default: return 'codicon-symbol-misc';
    }
  }
  
  function getRelativePath(fullPath) {
    // Simple relative path extraction
    const parts = fullPath.split('/');
    return parts.length > 2 ? '.../' + parts.slice(-2).join('/') : fullPath;
  }
  
  function updateLoadingState() {
    loadingIndicator.style.display = isLoading ? 'flex' : 'none';
  }
  
  // Global functions for HTML onclick handlers
  window.openFile = function(path, line) {
    vscode.postMessage({
      type: 'openFile',
      path: path,
      line: line
    });
  };
  
  window.previewDiff = function(path) {
    vscode.postMessage({
      type: 'previewDiff',
      path: path
    });
  };
  
  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();