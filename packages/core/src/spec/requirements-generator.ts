import { 
  RequirementsDoc, 
  UserStory, 
  AcceptanceCriterion, 
  SpecMetadata, 
  RepoContext, 
  Result, 
  ModelRequest,
  ModelRouter,
  ValidationResult
} from '../types/index.js';
import { 
  RequirementsPromptContext, 
  buildRequirementsPrompt, 
  buildRequirementsRefinementPrompt,
  REQUIREMENTS_VALIDATION_PROMPTS
} from './templates/requirements-templates.js';

export class RequirementsGenerator {
  constructor(private modelRouter: ModelRouter) {}

  async generateRequirements(
    userPrompt: string, 
    repoContext: RepoContext
  ): Promise<Result<RequirementsDoc>> {
    try {
      // Build context for requirements generation
      const promptContext: RequirementsPromptContext = {
        userPrompt,
        repoContext: {
          language: repoContext.language,
          framework: repoContext.framework,
          packageManager: repoContext.packageManager,
          testFramework: repoContext.testFramework,
          existingFiles: [], // TODO: Get from context engine
          codebaseSize: 'medium' // TODO: Calculate based on repo size
        }
      };

      const { system, user } = buildRequirementsPrompt(promptContext);

      // Generate requirements using model router
      const modelRequest: ModelRequest = {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        options: {
          model: 'claude-3-5-sonnet-20241022',
          maxTokens: 4000,
          temperature: 0.1,
          jsonMode: false
        },
        taskType: 'requirements_generation',
        priority: 'normal'
      };

      const response = await this.modelRouter.route(modelRequest);
      if (!response.success) {
        return { success: false, error: response.error };
      }

      // Parse the generated requirements
      const requirementsDoc = await this.parseRequirementsFromText(
        response.data.response.content,
        userPrompt
      );

      if (!requirementsDoc.success) {
        return requirementsDoc;
      }

      return { success: true, data: requirementsDoc.data };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to generate requirements: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async refineRequirements(
    currentRequirements: RequirementsDoc,
    refinementFocus: string
  ): Promise<Result<RequirementsDoc>> {
    try {
      const currentText = this.formatRequirementsAsMarkdown(currentRequirements);
      const { system, user } = buildRequirementsRefinementPrompt(currentText, refinementFocus);

      const modelRequest: ModelRequest = {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        options: {
          model: 'claude-3-5-sonnet-20241022',
          maxTokens: 4000,
          temperature: 0.1
        },
        taskType: 'requirements_refinement',
        priority: 'normal'
      };

      const response = await this.modelRouter.route(modelRequest);
      if (!response.success) {
        return { success: false, error: response.error };
      }

      const refinedDoc = await this.parseRequirementsFromText(
        response.data.response.content,
        'Refined requirements'
      );

      if (!refinedDoc.success) {
        return refinedDoc;
      }

      // Preserve original metadata but update timestamp
      refinedDoc.data.metadata = {
        ...currentRequirements.metadata,
        updatedAt: new Date(),
        version: this.incrementVersion(currentRequirements.metadata.version)
      };

      return { success: true, data: refinedDoc.data };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to refine requirements: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async validateRequirements(requirements: RequirementsDoc): Promise<Result<ValidationResult>> {
    try {
      const requirementsText = this.formatRequirementsAsMarkdown(requirements);
      const validationResults: ValidationResult = {
        isValid: true,
        errors: [],
        warnings: [],
        linting: [],
        typeChecking: [],
        tests: []
      };

      // Check completeness
      const completenessResult = await this.validateAspect(
        requirementsText, 
        REQUIREMENTS_VALIDATION_PROMPTS.completeness
      );
      
      // Check clarity
      const clarityResult = await this.validateAspect(
        requirementsText,
        REQUIREMENTS_VALIDATION_PROMPTS.clarity
      );

      // Check testability
      const testabilityResult = await this.validateAspect(
        requirementsText,
        REQUIREMENTS_VALIDATION_PROMPTS.testability
      );

      // Process validation results
      if (completenessResult.success && completenessResult.data.score < 7) {
        validationResults.warnings.push({
          file: 'requirements.md',
          line: 1,
          column: 1,
          message: `Completeness score: ${completenessResult.data.score}/10. ${completenessResult.data.issues.join('; ')}`,
          rule: 'completeness'
        });
      }

      if (clarityResult.success && clarityResult.data.score < 7) {
        validationResults.warnings.push({
          file: 'requirements.md',
          line: 1,
          column: 1,
          message: `Clarity score: ${clarityResult.data.score}/10. ${clarityResult.data.issues.join('; ')}`,
          rule: 'clarity'
        });
      }

      if (testabilityResult.success && testabilityResult.data.score < 7) {
        validationResults.errors.push({
          file: 'requirements.md',
          line: 1,
          column: 1,
          message: `Testability score: ${testabilityResult.data.score}/10. ${testabilityResult.data.issues.join('; ')}`,
          rule: 'testability',
          severity: 'error'
        });
        validationResults.isValid = false;
      }

      // Validate structure
      const structureValidation = this.validateRequirementsStructure(requirements);
      if (!structureValidation.success) {
        validationResults.errors.push({
          file: 'requirements.md',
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
        error: new Error(`Failed to validate requirements: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private async validateAspect(
    requirementsText: string, 
    prompt: string
  ): Promise<Result<{ score: number; issues: string[] }>> {
    try {
      const modelRequest: ModelRequest = {
        messages: [
          { role: 'user', content: prompt.replace('{requirements}', requirementsText) }
        ],
        options: {
          model: 'claude-3-5-sonnet-20241022',
          maxTokens: 1000,
          temperature: 0.1
        },
        taskType: 'requirements_validation',
        priority: 'normal'
      };

      const response = await this.modelRouter.route(modelRequest);
      if (!response.success) {
        return { success: false, error: response.error };
      }

      // Parse score and issues from response
      const content = response.data.response.content;
      const scoreMatch = content.match(/score[:\s]*(\d+)/i);
      const score = scoreMatch ? parseInt(scoreMatch[1]) : 5;
      
      // Extract issues (simple heuristic)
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

  private validateRequirementsStructure(requirements: RequirementsDoc): Result<void> {
    // Check basic structure
    if (!requirements.introduction || requirements.introduction.trim().length === 0) {
      return { success: false, error: new Error('Requirements document must have an introduction') };
    }

    if (!requirements.requirements || requirements.requirements.length === 0) {
      return { success: false, error: new Error('Requirements document must have at least one requirement') };
    }

    // Validate each user story
    for (const [index, story] of requirements.requirements.entries()) {
      if (!story.role || !story.want || !story.benefit) {
        return { 
          success: false, 
          error: new Error(`Requirement ${index + 1} missing role/want/benefit structure`) 
        };
      }

      if (!story.acceptanceCriteria || story.acceptanceCriteria.length === 0) {
        return { 
          success: false, 
          error: new Error(`Requirement ${index + 1} must have acceptance criteria`) 
        };
      }

      // Validate EARS format in acceptance criteria
      for (const [criteriaIndex, criteria] of story.acceptanceCriteria.entries()) {
        if (!this.isValidEARSFormat(criteria.description)) {
          return { 
            success: false, 
            error: new Error(`Requirement ${index + 1}, criteria ${criteriaIndex + 1} does not follow EARS format`) 
          };
        }
      }
    }

    return { success: true, data: undefined };
  }

  private isValidEARSFormat(text: string): boolean {
    const earsPatterns = [
      /^WHEN\s+.+\s+THEN\s+.+\s+SHALL\s+.+/i,
      /^IF\s+.+\s+THEN\s+.+\s+SHALL\s+.+/i,
      /^GIVEN\s+.+\s+WHEN\s+.+\s+THEN\s+.+\s+SHALL\s+.+/i,
      /^WHERE\s+.+\s+.+\s+SHALL\s+.+/i
    ];

    return earsPatterns.some(pattern => pattern.test(text.trim()));
  }

  private async parseRequirementsFromText(
    text: string, 
    originalPrompt: string
  ): Promise<Result<RequirementsDoc>> {
    try {
      // Extract introduction
      const introMatch = text.match(/## Introduction\s*\n(.*?)(?=\n## |$)/s);
      const introduction = introMatch ? introMatch[1].trim() : '';

      // Extract requirements sections
      const requirementsMatch = text.match(/## Requirements\s*\n(.*?)(?=\n## |$)/s);
      if (!requirementsMatch) {
        return { 
          success: false, 
          error: new Error('Could not find requirements section in generated text') 
        };
      }

      const requirementsText = requirementsMatch[1];
      const requirements = await this.parseUserStories(requirementsText);

      if (!requirements.success) {
        return requirements;
      }

      const metadata: SpecMetadata = {
        id: this.generateId(),
        name: this.extractFeatureName(originalPrompt),
        version: '1.0.0',
        createdAt: new Date(),
        updatedAt: new Date(),
        author: 'Forge AI',
        status: 'draft'
      };

      return {
        success: true,
        data: {
          introduction,
          requirements: requirements.data,
          metadata
        }
      };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to parse requirements: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private async parseUserStories(text: string): Promise<Result<UserStory[]>> {
    try {
      const stories: UserStory[] = [];
      
      // Split by requirement headers (### Requirement N)
      const sections = text.split(/### Requirement \d+/);
      
      for (let i = 1; i < sections.length; i++) {
        const section = sections[i];
        
        // Extract user story
        const storyMatch = section.match(/\*\*User Story:\*\*\s*As a (.+?), I want (.+?), so that (.+?)(?=\n|$)/s);
        if (!storyMatch) continue;

        const [, role, want, benefit] = storyMatch;
        
        // Extract title (first line before user story)
        const titleMatch = section.match(/^\s*(.+?)(?=\n)/);
        const title = titleMatch ? titleMatch[1].trim() : `Requirement ${i}`;

        // Extract acceptance criteria
        const criteriaMatch = section.match(/#### Acceptance Criteria\s*\n(.*?)(?=\n### |$)/s);
        const criteriaText = criteriaMatch ? criteriaMatch[1] : '';
        
        const acceptanceCriteria = this.parseAcceptanceCriteria(criteriaText);

        const story: UserStory = {
          id: this.generateId(),
          title,
          description: `As a ${role}, I want ${want}, so that ${benefit}`,
          role: role.trim(),
          want: want.trim(),
          benefit: benefit.trim(),
          acceptanceCriteria,
          priority: 'medium' // Default priority
        };

        stories.push(story);
      }

      return { success: true, data: stories };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to parse user stories: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private parseAcceptanceCriteria(text: string): AcceptanceCriterion[] {
    const criteria: AcceptanceCriterion[] = [];
    const lines = text.split('\n').filter(line => line.trim().match(/^\d+\./));

    for (const line of lines) {
      const match = line.match(/^\d+\.\s*(.+)$/);
      if (!match) continue;

      const description = match[1].trim();
      const type = this.determineEARSType(description);
      const { condition, expectedResult } = this.parseEARSComponents(description);

      criteria.push({
        id: this.generateId(),
        description,
        type,
        condition,
        expectedResult
      });
    }

    return criteria;
  }

  private determineEARSType(text: string): 'when_then' | 'if_then' | 'given_when_then' {
    if (text.includes('GIVEN') && text.includes('WHEN') && text.includes('THEN')) {
      return 'given_when_then';
    } else if (text.includes('IF') && text.includes('THEN')) {
      return 'if_then';
    } else {
      return 'when_then';
    }
  }

  private parseEARSComponents(text: string): { condition: string; expectedResult: string } {
    // Extract condition and expected result based on EARS patterns
    let condition = '';
    let expectedResult = '';

    if (text.includes('WHEN') && text.includes('THEN')) {
      const parts = text.split(/\s+THEN\s+/i);
      condition = parts[0].replace(/^(GIVEN\s+.*?\s+)?WHEN\s+/i, '').trim();
      expectedResult = parts[1].replace(/\s+SHALL\s+/i, ' SHALL ').trim();
    } else if (text.includes('IF') && text.includes('THEN')) {
      const parts = text.split(/\s+THEN\s+/i);
      condition = parts[0].replace(/^IF\s+/i, '').trim();
      expectedResult = parts[1].replace(/\s+SHALL\s+/i, ' SHALL ').trim();
    } else {
      condition = text;
      expectedResult = text;
    }

    return { condition, expectedResult };
  }

  private formatRequirementsAsMarkdown(requirements: RequirementsDoc): string {
    let markdown = `# Requirements Document\n\n`;
    markdown += `## Introduction\n\n${requirements.introduction}\n\n`;
    markdown += `## Requirements\n\n`;

    requirements.requirements.forEach((story, index) => {
      markdown += `### Requirement ${index + 1}\n\n`;
      markdown += `**User Story:** As a ${story.role}, I want ${story.want}, so that ${story.benefit}\n\n`;
      markdown += `#### Acceptance Criteria\n\n`;
      
      story.acceptanceCriteria.forEach((criteria, criteriaIndex) => {
        markdown += `${criteriaIndex + 1}. ${criteria.description}\n`;
      });
      
      markdown += '\n';
    });

    return markdown;
  }

  private generateId(): string {
    return Math.random().toString(36).substr(2, 9);
  }

  private extractFeatureName(prompt: string): string {
    // Simple heuristic to extract feature name from prompt
    const words = prompt.split(' ').slice(0, 3);
    return words.join('-').toLowerCase().replace(/[^a-z0-9-]/g, '');
  }

  private incrementVersion(version: string): string {
    const parts = version.split('.');
    const patch = parseInt(parts[2] || '0') + 1;
    return `${parts[0]}.${parts[1]}.${patch}`;
  }
}