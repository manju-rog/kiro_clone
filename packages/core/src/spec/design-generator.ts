import { 
  DesignDoc, 
  RequirementsDoc, 
  RepoContext, 
  Result, 
  ModelRequest,
  ModelRouter,
  ValidationResult,
  ArchitectureSection,
  ComponentSpec,
  DiagramSpec,
  DataModelSpec,
  ErrorHandlingSpec,
  TestingStrategySpec,
  SpecMetadata
} from '../types/index.js';
import { 
  DesignPromptContext, 
  buildDesignPrompt, 
  buildDesignRefinementPrompt,
  DESIGN_VALIDATION_PROMPTS
} from './templates/design-templates.js';

export class DesignGenerator {
  constructor(private modelRouter: ModelRouter) {}

  async generateDesign(
    requirements: RequirementsDoc, 
    repoContext: RepoContext
  ): Promise<Result<DesignDoc>> {
    try {
      const promptContext: DesignPromptContext = {
        requirements,
        repoContext
      };

      const { system, user } = buildDesignPrompt(promptContext);

      const modelRequest: ModelRequest = {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        options: {
          model: 'claude-3-5-sonnet-20241022',
          maxTokens: 6000,
          temperature: 0.1
        },
        taskType: 'design_generation',
        priority: 'normal'
      };

      const response = await this.modelRouter.route(modelRequest);
      if (!response.success) {
        return { success: false, error: response.error };
      }

      const designDoc = await this.parseDesignFromText(
        response.data.response.content,
        requirements.metadata
      );

      if (!designDoc.success) {
        return designDoc;
      }

      return { success: true, data: designDoc.data };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to generate design: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async refineDesign(
    currentDesign: DesignDoc,
    refinementFocus: string
  ): Promise<Result<DesignDoc>> {
    try {
      const currentText = this.formatDesignAsMarkdown(currentDesign);
      const { system, user } = buildDesignRefinementPrompt(currentText, refinementFocus);

      const modelRequest: ModelRequest = {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        options: {
          model: 'claude-3-5-sonnet-20241022',
          maxTokens: 6000,
          temperature: 0.1
        },
        taskType: 'design_refinement',
        priority: 'normal'
      };

      const response = await this.modelRouter.route(modelRequest);
      if (!response.success) {
        return { success: false, error: response.error };
      }

      const refinedDoc = await this.parseDesignFromText(
        response.data.response.content,
        currentDesign.metadata
      );

      if (!refinedDoc.success) {
        return refinedDoc;
      }

      // Update metadata
      refinedDoc.data.metadata = {
        ...currentDesign.metadata,
        updatedAt: new Date(),
        version: this.incrementVersion(currentDesign.metadata.version)
      };

      return { success: true, data: refinedDoc.data };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to refine design: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async validateDesign(design: DesignDoc): Promise<Result<ValidationResult>> {
    try {
      const designText = this.formatDesignAsMarkdown(design);
      const validationResults: ValidationResult = {
        isValid: true,
        errors: [],
        warnings: [],
        linting: [],
        typeChecking: [],
        tests: []
      };

      // Validate completeness
      const completenessResult = await this.validateAspect(
        designText, 
        DESIGN_VALIDATION_PROMPTS.completeness
      );
      
      // Validate consistency
      const consistencyResult = await this.validateAspect(
        designText,
        DESIGN_VALIDATION_PROMPTS.consistency
      );

      // Validate implementability
      const implementabilityResult = await this.validateAspect(
        designText,
        DESIGN_VALIDATION_PROMPTS.implementability
      );

      // Process validation results
      this.processValidationResult(completenessResult, 'completeness', validationResults);
      this.processValidationResult(consistencyResult, 'consistency', validationResults);
      this.processValidationResult(implementabilityResult, 'implementability', validationResults);

      // Validate structure
      const structureValidation = this.validateDesignStructure(design);
      if (!structureValidation.success) {
        validationResults.errors.push({
          file: 'design.md',
          line: 1,
          column: 1,
          message: structureValidation.error.message,
          rule: 'structure',
          severity: 'error'
        });
        validationResults.isValid = false;
      }

      return { success: true, data: validationResults };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to validate design: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private async validateAspect(
    designText: string, 
    prompt: string
  ): Promise<Result<{ score: number; issues: string[] }>> {
    try {
      const modelRequest: ModelRequest = {
        messages: [
          { role: 'user', content: prompt.replace('{design}', designText) }
        ],
        options: {
          model: 'claude-3-5-sonnet-20241022',
          maxTokens: 1000,
          temperature: 0.1
        },
        taskType: 'design_validation',
        priority: 'normal'
      };

      const response = await this.modelRouter.route(modelRequest);
      if (!response.success) {
        return { success: false, error: response.error };
      }

      const content = response.data.response.content;
      const scoreMatch = content.match(/score[:\s]*(\d+)/i);
      const score = scoreMatch ? parseInt(scoreMatch[1]) : 5;
      
      const lines = content.split('\n').filter(line => 
        line.trim().startsWith('-') || 
        line.trim().startsWith('*') ||
        line.trim().match(/^\d+\./)
      );
      const issues = lines.map(line => line.replace(/^[-*\d.]\s*/, '').trim());

      return { success: true, data: { score, issues } };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Validation aspect failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private processValidationResult(
    result: Result<{ score: number; issues: string[] }>,
    aspect: string,
    validationResults: ValidationResult
  ): void {
    if (result.success) {
      if (result.data.score < 6) {
        validationResults.errors.push({
          file: 'design.md',
          line: 1,
          column: 1,
          message: `${aspect} score: ${result.data.score}/10. ${result.data.issues.join('; ')}`,
          rule: aspect,
          severity: 'error'
        });
        validationResults.isValid = false;
      } else if (result.data.score < 8) {
        validationResults.warnings.push({
          file: 'design.md',
          line: 1,
          column: 1,
          message: `${aspect} score: ${result.data.score}/10. ${result.data.issues.join('; ')}`,
          rule: aspect
        });
      }
    }
  }

  private validateDesignStructure(design: DesignDoc): Result<void> {
    if (!design.overview || design.overview.trim().length === 0) {
      return { success: false, error: new Error('Design must have an overview section') };
    }

    if (!design.architecture) {
      return { success: false, error: new Error('Design must have an architecture section') };
    }

    if (!design.components || design.components.length === 0) {
      return { success: false, error: new Error('Design must define at least one component') };
    }

    if (!design.diagrams || design.diagrams.length === 0) {
      return { success: false, error: new Error('Design must include at least one diagram') };
    }

    // Validate components have proper structure
    for (const [index, component] of design.components.entries()) {
      if (!component.name || !component.description) {
        return { 
          success: false, 
          error: new Error(`Component ${index + 1} missing name or description`) 
        };
      }

      if (!component.interfaces || component.interfaces.length === 0) {
        return { 
          success: false, 
          error: new Error(`Component ${component.name} must define at least one interface`) 
        };
      }
    }

    return { success: true, data: undefined };
  }

  private async parseDesignFromText(
    text: string, 
    baseMetadata: SpecMetadata
  ): Promise<Result<DesignDoc>> {
    try {
      // Extract overview
      const overviewMatch = text.match(/## Overview\s*\n(.*?)(?=\n## |$)/s);
      const overview = overviewMatch ? overviewMatch[1].trim() : '';

      // Parse architecture section
      const architecture = this.parseArchitectureSection(text);
      
      // Parse components
      const components = this.parseComponents(text);
      
      // Parse diagrams
      const diagrams = this.parseDiagrams(text);
      
      // Parse data models
      const dataModels = this.parseDataModels(text);
      
      // Parse error handling
      const errorHandling = this.parseErrorHandling(text);
      
      // Parse testing strategy
      const testingStrategy = this.parseTestingStrategy(text);

      const metadata: SpecMetadata = {
        ...baseMetadata,
        updatedAt: new Date()
      };

      return {
        success: true,
        data: {
          overview,
          architecture,
          components,
          diagrams,
          dataModels,
          errorHandling,
          testingStrategy,
          metadata
        }
      };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to parse design: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private parseArchitectureSection(text: string): ArchitectureSection {
    const archMatch = text.match(/## Architecture\s*\n(.*?)(?=\n## |$)/s);
    const archText = archMatch ? archMatch[1] : '';

    return {
      overview: archText.split('\n')[0] || '',
      patterns: this.extractListItems(archText, 'Patterns'),
      constraints: this.extractListItems(archText, 'Constraints'),
      decisions: [] // TODO: Parse architecture decisions
    };
  }

  private parseComponents(text: string): ComponentSpec[] {
    const components: ComponentSpec[] = [];
    const componentMatches = text.matchAll(/### Component: (.+?)\n(.*?)(?=\n### |$)/gs);

    for (const match of componentMatches) {
      const name = match[1].trim();
      const content = match[2];
      
      const descMatch = content.match(/\*\*Description:\*\*\s*(.+?)(?=\n|$)/);
      const description = descMatch ? descMatch[1].trim() : '';
      
      const responsibilities = this.extractListItems(content, 'Responsibilities');
      const dependencies = this.extractListItems(content, 'Dependencies');
      
      // Parse interfaces from TypeScript code blocks
      const interfaces = this.parseInterfacesFromContent(content);

      components.push({
        name,
        description,
        responsibilities,
        interfaces,
        dependencies
      });
    }

    return components;
  }

  private parseDiagrams(text: string): DiagramSpec[] {
    const diagrams: DiagramSpec[] = [];
    const mermaidMatches = text.matchAll(/```mermaid\n(.*?)\n```/gs);

    for (const match of mermaidMatches) {
      const content = match[1];
      const lines = content.split('\n');
      const firstLine = lines[0].trim();
      
      let type: DiagramSpec['type'] = 'flow';
      if (firstLine.includes('C4Context')) type = 'c4';
      else if (firstLine.includes('sequenceDiagram')) type = 'sequence';
      else if (firstLine.includes('classDiagram')) type = 'class';

      const titleMatch = content.match(/title\s+(.+)/);
      const title = titleMatch ? titleMatch[1].trim() : 'Untitled Diagram';

      diagrams.push({
        type,
        title,
        content,
        description: `${type} diagram showing ${title.toLowerCase()}`
      });
    }

    return diagrams;
  }

  private parseDataModels(text: string): DataModelSpec[] {
    // Simple parsing - look for data model sections
    const models: DataModelSpec[] = [];
    const modelMatches = text.matchAll(/### Data Model: (.+?)\n(.*?)(?=\n### |$)/gs);

    for (const match of modelMatches) {
      const name = match[1].trim();
      const content = match[2];
      
      models.push({
        name,
        properties: [], // TODO: Parse properties from content
        relationships: [], // TODO: Parse relationships
        constraints: this.extractListItems(content, 'Constraints')
      });
    }

    return models;
  }

  private parseErrorHandling(text: string): ErrorHandlingSpec {
    const errorMatch = text.match(/## Error Handling\s*\n(.*?)(?=\n## |$)/s);
    const errorText = errorMatch ? errorMatch[1] : '';

    return {
      errorTypes: [], // TODO: Parse error types
      strategies: [], // TODO: Parse strategies
      logging: {
        levels: ['error', 'warn', 'info', 'debug'],
        format: 'structured',
        destinations: ['console', 'file']
      }
    };
  }

  private parseTestingStrategy(text: string): TestingStrategySpec {
    const testMatch = text.match(/## Testing Strategy\s*\n(.*?)(?=\n## |$)/s);
    const testText = testMatch ? testMatch[1] : '';

    return {
      levels: [
        { level: 'unit', description: 'Component unit tests', tools: ['vitest'], coverage: 90 },
        { level: 'integration', description: 'Integration tests', tools: ['vitest'], coverage: 80 },
        { level: 'e2e', description: 'End-to-end tests', tools: ['playwright'], coverage: 70 }
      ],
      frameworks: ['vitest', 'playwright'],
      coverage: {
        target: 85,
        excludes: ['**/*.test.ts', '**/dist/**'],
        reports: ['html', 'lcov']
      },
      automation: {
        triggers: ['commit', 'pr'],
        pipeline: ['lint', 'test', 'coverage'],
        notifications: ['slack', 'email']
      }
    };
  }

  private parseInterfacesFromContent(content: string): any[] {
    // Simple interface parsing - would need more sophisticated parsing for real use
    return [{
      name: 'DefaultInterface',
      methods: [],
      properties: []
    }];
  }

  private extractListItems(text: string, section: string): string[] {
    const sectionMatch = text.match(new RegExp(`\\*\\*${section}:\\*\\*\\s*\\n([\\s\\S]*?)(?=\\n\\*\\*|$)`));
    if (!sectionMatch) return [];

    const items = sectionMatch[1]
      .split('\n')
      .filter(line => line.trim().startsWith('-') || line.trim().startsWith('*'))
      .map(line => line.replace(/^[-*]\s*/, '').trim())
      .filter(item => item.length > 0);

    return items;
  }

  private formatDesignAsMarkdown(design: DesignDoc): string {
    let markdown = `# ${design.metadata.name} Technical Design\n\n`;
    markdown += `## Overview\n\n${design.overview}\n\n`;
    
    markdown += `## Architecture\n\n${design.architecture.overview}\n\n`;
    
    markdown += `## Components\n\n`;
    design.components.forEach(component => {
      markdown += `### Component: ${component.name}\n\n`;
      markdown += `**Description:** ${component.description}\n\n`;
      markdown += `**Responsibilities:**\n`;
      component.responsibilities.forEach(resp => {
        markdown += `- ${resp}\n`;
      });
      markdown += '\n';
    });

    markdown += `## Diagrams\n\n`;
    design.diagrams.forEach(diagram => {
      markdown += `### ${diagram.title}\n\n`;
      markdown += `\`\`\`mermaid\n${diagram.content}\n\`\`\`\n\n`;
    });

    return markdown;
  }

  private generateId(): string {
    return Math.random().toString(36).substr(2, 9);
  }

  private incrementVersion(version: string): string {
    const parts = version.split('.');
    const patch = parseInt(parts[2] || '0') + 1;
    return `${parts[0]}.${parts[1]}.${patch}`;
  }
}