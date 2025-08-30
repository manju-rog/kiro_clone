# Chat Interface Implementation

This directory contains the implementation of the chat interface and webview for the Forge VS Code extension.

## Overview

The chat interface provides a conversational way to interact with Forge's AI capabilities, including:

- **Spec-driven development**: Create requirements, designs, and task plans through natural language
- **Code understanding**: Ask questions about your codebase with intelligent context
- **Safe code editing**: Request changes that are presented as reviewable patches
- **Real-time communication**: WebSocket-based updates and context synchronization

## Architecture

### Components

1. **ChatWebviewProvider** (`chat-webview-provider.ts`)
   - Main webview provider that handles VS Code integration
   - Manages message history and context state
   - Handles communication with orchestrator service
   - Supports WebSocket for real-time updates

2. **Chat Types** (`chat-types.ts`)
   - TypeScript interfaces for all chat-related data structures
   - Ensures type safety across the chat system
   - Defines message formats, context structures, and metadata

3. **Chat UI** (`../media/chat.js` and `../media/chat.css`)
   - Frontend JavaScript for the webview interface
   - Handles user interactions and message rendering
   - Provides syntax highlighting and context visualization
   - Responsive design with VS Code theme integration

### Data Flow

```
User Input → WebView → ChatWebviewProvider → OrchestratorClient → Chat Routes → Model Router → LLM Provider
                ↓                                                                                    ↓
VS Code UI ← WebView ← ChatWebviewProvider ← OrchestratorClient ← Chat Routes ← Response Processing ←
```

## Features

### Message Types

- **User Messages**: Questions, requests, and commands from the developer
- **Assistant Messages**: AI responses with optional context and citations
- **System Messages**: Status updates and welcome messages
- **Error Messages**: Error notifications with actionable information

### Context Management

The chat interface maintains intelligent context about your codebase:

- **Active Files**: Currently open or recently modified files
- **Symbols**: Functions, classes, and other code symbols in scope
- **Citations**: References to specific files and line numbers in responses
- **Context Map**: Visual representation of active context

### Real-time Features

- **WebSocket Connection**: Live updates and context synchronization
- **Typing Indicators**: Shows when the AI is processing
- **Model Switching**: Dynamic model selection based on task type
- **Cost Tracking**: Real-time token and cost monitoring

### Code Highlighting

The interface provides syntax highlighting for:
- JavaScript/TypeScript
- Python
- Java
- CSS
- Generic code blocks with keyword highlighting

## Usage

### Basic Chat

```typescript
// Send a simple message
chatProvider.sendMessage("How does the authentication system work?");

// Add context files
chatProvider.addContextFile({
  path: '/src/auth/login.ts',
  name: 'login.ts',
  language: 'typescript',
  size: 2048,
  lastModified: new Date(),
  isActive: true
});
```

### Context Management

```typescript
// Add a symbol to context
chatProvider.addContextSymbol({
  name: 'authenticateUser',
  type: 'function',
  file: '/src/auth/login.ts',
  line: 25,
  signature: 'function authenticateUser(credentials: LoginCredentials): Promise<User>'
});

// Clear all context
chatProvider.clearContext();
```

### Message Handling

```typescript
// Handle different message types
const message: ChatMessage = {
  id: generateId(),
  type: 'assistant',
  content: 'I found the authentication logic in [login.ts:25]',
  timestamp: new Date(),
  citations: [
    { file: 'login.ts', line: 25 }
  ],
  metadata: {
    tokens: 150,
    cost: 0.002,
    model: 'claude-3-5-sonnet-20241022',
    duration: 1200
  }
};
```

## Configuration

### WebView Settings

The webview is configured with:
- Script execution enabled for interactive features
- Local resource access for assets and media
- Content Security Policy for security
- VS Code theme integration

### WebSocket Connection

Real-time features require WebSocket connection to the orchestrator:
- Automatic reconnection with exponential backoff
- Session management and state synchronization
- Error handling and graceful degradation

## Testing

### Unit Tests

- **Type Validation**: Ensures all interfaces are correctly implemented
- **Message Processing**: Tests message formatting and citation extraction
- **Context Management**: Validates context file and symbol handling
- **WebSocket Handling**: Tests connection management and message routing

### Integration Tests

- **End-to-End Chat Flow**: Complete message sending and receiving
- **Context Synchronization**: Real-time context updates
- **Error Scenarios**: Network failures and recovery
- **Performance**: Message rendering and large context handling

### Running Tests

```bash
# Run all chat-related tests
npm test -- --run src/views/

# Run specific test files
npm test -- --run src/views/chat-types.test.ts
npm test -- --run src/views/chat-integration.test.ts
```

## Styling

The chat interface uses VS Code's theme system:

- **Colors**: Automatically adapts to light/dark themes
- **Fonts**: Uses VS Code's configured font family and size
- **Icons**: Codicons for consistent iconography
- **Layout**: Responsive design that works in different panel sizes

### CSS Variables

Key CSS variables used:
- `--vscode-editor-background`: Main background color
- `--vscode-editor-foreground`: Primary text color
- `--vscode-input-background`: Input field background
- `--vscode-button-background`: Button colors
- `--vscode-panel-border`: Border colors

## Security

### Content Security Policy

The webview implements strict CSP:
- No inline scripts (nonce-based execution)
- Local resources only for assets
- No external network access from webview
- Sanitized message content

### Data Handling

- **Local First**: All data stored locally by default
- **Secret Detection**: Automatic masking of sensitive information
- **Context Filtering**: Respects red zone path exclusions
- **Audit Logging**: All interactions are logged for security

## Performance

### Optimization Strategies

- **Virtual Scrolling**: Efficient rendering of large message histories
- **Context Caching**: Intelligent caching of frequently accessed context
- **Lazy Loading**: Progressive loading of message content
- **Debounced Updates**: Efficient WebSocket message handling

### Memory Management

- **Message Limits**: Automatic cleanup of old messages
- **Context Pruning**: Removes stale context automatically
- **Resource Cleanup**: Proper disposal of WebSocket connections
- **Event Listener Management**: Prevents memory leaks

## Troubleshooting

### Common Issues

1. **WebSocket Connection Failures**
   - Check orchestrator service is running
   - Verify network connectivity
   - Review firewall settings

2. **Context Not Updating**
   - Ensure files are within workspace
   - Check file permissions
   - Verify indexing is complete

3. **Messages Not Rendering**
   - Check browser console for errors
   - Verify CSP compliance
   - Review message format validation

### Debug Mode

Enable debug logging:
```typescript
// In extension settings
"forge.debug.chat": true
```

This enables:
- Detailed WebSocket message logging
- Context update tracing
- Performance metrics
- Error stack traces

## Future Enhancements

### Planned Features

- **Voice Input**: Speech-to-text for hands-free interaction
- **Message Threading**: Organize related conversations
- **Collaborative Chat**: Multi-user chat sessions
- **Plugin System**: Extensible chat commands and integrations

### Performance Improvements

- **Streaming Responses**: Real-time response streaming
- **Predictive Context**: AI-powered context suggestions
- **Offline Mode**: Limited functionality without network
- **Mobile Support**: Responsive design for mobile VS Code

## Contributing

When contributing to the chat interface:

1. **Follow TypeScript Standards**: Use strict typing and interfaces
2. **Test Coverage**: Maintain >90% test coverage
3. **Accessibility**: Ensure keyboard navigation and screen reader support
4. **Performance**: Profile changes for memory and CPU impact
5. **Security**: Review for potential XSS or data leakage issues

### Code Style

- Use descriptive variable names
- Add JSDoc comments for public methods
- Follow VS Code extension patterns
- Implement proper error handling
- Use async/await for promises

### Pull Request Process

1. Create feature branch from main
2. Implement changes with tests
3. Update documentation
4. Run full test suite
5. Submit PR with detailed description