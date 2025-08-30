import { 
  RequirementsDoc, 
  UserStory, 
  AcceptanceCriterion, 
  ValidationResult, 
  ValidationError, 
  ValidationWarning,
  Result 
} from '../../types/index.js';

export class RequirementsValidator {
  
  async validateRequirements(requirements: RequirementsDoc): Promise<Result<ValidationResult>> {
    try {
      const result: ValidationResult = {
        isValid: true,
        errors: [],
        warnings: [],
        linting: [],
        typeChecking: [],
        tests: []
      };

      // Validate document structure
      this.validateDocumentStructure(requirements, result);
      
      // Validate each user story
      requirements.requirements.forEach((story, index) => {
        this.validateUserStory(story, index, result);
      });

      // Validate overall completeness
      this.validateCompleteness(requirements, result);

      // Set overall validity
      result.isValid = result.errors.length === 0;

      return { success: true, data: result };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Validation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private validateDocumentStructure(requirements: RequirementsDoc, result: ValidationResult): void {
    // Check introduction
    if (!requirements.introduction || requirements.introduction.trim().length === 0) {
      result.errors.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: 'Requirements document must have a non-empty introduction',
        rule: 'document-structure',
        severity: 'error'
      });
    } else if (requirements.introduction.length < 50) {
      result.warnings.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: 'Introduction is very short. Consider providing more context about the feature.',
        rule: 'introduction-length'
      });
    }

    // Check requirements array
    if (!requirements.requirements || requirements.requirements.length === 0) {
      result.errors.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: 'Requirements document must contain at least one requirement',
        rule: 'document-structure',
        severity: 'error'
      });
    }

    // Check metadata
    if (!requirements.metadata) {
      result.errors.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: 'Requirements document must have metadata',
        rule: 'document-structure',
        severity: 'error'
      });
    } else {
      this.validateMetadata(requirements.metadata, result);
    }
  }

  private validateMetadata(metadata: any, result: ValidationResult): void {
    const requiredFields = ['id', 'name', 'version', 'createdAt', 'updatedAt', 'author', 'status'];
    
    for (const field of requiredFields) {
      if (!metadata[field]) {
        result.errors.push({
          file: 'requirements.md',
          line: 1,
          column: 1,
          message: `Metadata missing required field: ${field}`,
          rule: 'metadata-completeness',
          severity: 'error'
        });
      }
    }

    // Validate status
    const validStatuses = ['draft', 'approved', 'implemented'];
    if (metadata.status && !validStatuses.includes(metadata.status)) {
      result.errors.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: `Invalid status: ${metadata.status}. Must be one of: ${validStatuses.join(', ')}`,
        rule: 'metadata-validation',
        severity: 'error'
      });
    }
  }

  private validateUserStory(story: UserStory, index: number, result: ValidationResult): void {
    const storyLine = this.calculateStoryLine(index);

    // Validate required fields
    if (!story.id) {
      result.errors.push({
        file: 'requirements.md',
        line: storyLine,
        column: 1,
        message: `Requirement ${index + 1}: Missing ID`,
        rule: 'user-story-structure',
        severity: 'error'
      });
    }

    if (!story.title || story.title.trim().length === 0) {
      result.errors.push({
        file: 'requirements.md',
        line: storyLine,
        column: 1,
        message: `Requirement ${index + 1}: Missing or empty title`,
        rule: 'user-story-structure',
        severity: 'error'
      });
    }

    // Validate role/want/benefit structure
    this.validateRoleWantBenefit(story, index, storyLine, result);

    // Validate acceptance criteria
    this.validateAcceptanceCriteria(story, index, storyLine, result);

    // Validate priority
    const validPriorities = ['low', 'medium', 'high', 'critical'];
    if (!validPriorities.includes(story.priority)) {
      result.errors.push({
        file: 'requirements.md',
        line: storyLine,
        column: 1,
        message: `Requirement ${index + 1}: Invalid priority '${story.priority}'. Must be one of: ${validPriorities.join(', ')}`,
        rule: 'priority-validation',
        severity: 'error'
      });
    }
  }

  private validateRoleWantBenefit(story: UserStory, index: number, line: number, result: ValidationResult): void {
    // Check role
    if (!story.role || story.role.trim().length === 0) {
      result.errors.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${index + 1}: Missing role in user story`,
        rule: 'user-story-format',
        severity: 'error'
      });
    } else if (story.role.length < 3) {
      result.warnings.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${index + 1}: Role is very short. Consider being more specific.`,
        rule: 'role-specificity'
      });
    }

    // Check want
    if (!story.want || story.want.trim().length === 0) {
      result.errors.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${index + 1}: Missing 'want' in user story`,
        rule: 'user-story-format',
        severity: 'error'
      });
    } else if (story.want.length < 10) {
      result.warnings.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${index + 1}: 'Want' statement is very short. Consider being more descriptive.`,
        rule: 'want-specificity'
      });
    }

    // Check benefit
    if (!story.benefit || story.benefit.trim().length === 0) {
      result.errors.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${index + 1}: Missing benefit in user story`,
        rule: 'user-story-format',
        severity: 'error'
      });
    } else if (story.benefit.length < 10) {
      result.warnings.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${index + 1}: Benefit statement is very short. Consider explaining the value more clearly.`,
        rule: 'benefit-specificity'
      });
    }

    // Check for proper user story format in description
    const expectedFormat = `As a ${story.role}, I want ${story.want}, so that ${story.benefit}`;
    if (story.description && !story.description.includes('As a') && !story.description.includes('I want')) {
      result.warnings.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${index + 1}: Description doesn't follow standard user story format`,
        rule: 'user-story-format'
      });
    }
  }

  private validateAcceptanceCriteria(story: UserStory, index: number, line: number, result: ValidationResult): void {
    if (!story.acceptanceCriteria || story.acceptanceCriteria.length === 0) {
      result.errors.push({
        file: 'requirements.md',
        line: line + 2, // Approximate line for acceptance criteria
        column: 1,
        message: `Requirement ${index + 1}: Must have at least one acceptance criterion`,
        rule: 'acceptance-criteria-required',
        severity: 'error'
      });
      return;
    }

    story.acceptanceCriteria.forEach((criteria, criteriaIndex) => {
      this.validateAcceptanceCriterion(criteria, index, criteriaIndex, line + 3 + criteriaIndex, result);
    });

    // Check for sufficient coverage
    if (story.acceptanceCriteria.length < 2) {
      result.warnings.push({
        file: 'requirements.md',
        line: line + 2,
        column: 1,
        message: `Requirement ${index + 1}: Consider adding more acceptance criteria for better coverage`,
        rule: 'acceptance-criteria-coverage'
      });
    }
  }

  private validateAcceptanceCriterion(
    criteria: AcceptanceCriterion, 
    storyIndex: number, 
    criteriaIndex: number, 
    line: number, 
    result: ValidationResult
  ): void {
    // Check required fields
    if (!criteria.id) {
      result.errors.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${storyIndex + 1}, Criteria ${criteriaIndex + 1}: Missing ID`,
        rule: 'acceptance-criteria-structure',
        severity: 'error'
      });
    }

    if (!criteria.description || criteria.description.trim().length === 0) {
      result.errors.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${storyIndex + 1}, Criteria ${criteriaIndex + 1}: Missing description`,
        rule: 'acceptance-criteria-structure',
        severity: 'error'
      });
      return;
    }

    // Validate EARS format
    if (!this.isValidEARSFormat(criteria.description)) {
      result.errors.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${storyIndex + 1}, Criteria ${criteriaIndex + 1}: Does not follow EARS format (WHEN/IF/GIVEN...THEN...SHALL)`,
        rule: 'ears-format',
        severity: 'error'
      });
    }

    // Check for testability
    if (!this.isTestable(criteria.description)) {
      result.warnings.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${storyIndex + 1}, Criteria ${criteriaIndex + 1}: May not be easily testable. Consider making it more specific and measurable.`,
        rule: 'testability'
      });
    }

    // Validate type consistency
    const detectedType = this.determineEARSType(criteria.description);
    if (criteria.type && criteria.type !== detectedType) {
      result.warnings.push({
        file: 'requirements.md',
        line: line,
        column: 1,
        message: `Requirement ${storyIndex + 1}, Criteria ${criteriaIndex + 1}: Type mismatch. Detected '${detectedType}' but marked as '${criteria.type}'`,
        rule: 'type-consistency'
      });
    }
  }

  private validateCompleteness(requirements: RequirementsDoc, result: ValidationResult): void {
    // Check for common missing requirement types
    const hasSecurityRequirement = requirements.requirements.some(story => 
      story.title.toLowerCase().includes('security') || 
      story.description.toLowerCase().includes('security') ||
      story.acceptanceCriteria.some(criteria => criteria.description.toLowerCase().includes('security'))
    );

    const hasErrorHandlingRequirement = requirements.requirements.some(story =>
      story.title.toLowerCase().includes('error') ||
      story.description.toLowerCase().includes('error') ||
      story.acceptanceCriteria.some(criteria => 
        criteria.description.toLowerCase().includes('error') ||
        criteria.description.toLowerCase().includes('fail')
      )
    );

    const hasPerformanceRequirement = requirements.requirements.some(story =>
      story.title.toLowerCase().includes('performance') ||
      story.description.toLowerCase().includes('performance') ||
      story.acceptanceCriteria.some(criteria => 
        criteria.description.toLowerCase().includes('performance') ||
        criteria.description.toLowerCase().includes('speed') ||
        criteria.description.toLowerCase().includes('latency')
      )
    );

    if (!hasSecurityRequirement) {
      result.warnings.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: 'Consider adding security requirements if applicable to this feature',
        rule: 'completeness-security'
      });
    }

    if (!hasErrorHandlingRequirement) {
      result.warnings.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: 'Consider adding error handling requirements',
        rule: 'completeness-error-handling'
      });
    }

    if (!hasPerformanceRequirement && requirements.requirements.length > 3) {
      result.warnings.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: 'Consider adding performance requirements for complex features',
        rule: 'completeness-performance'
      });
    }

    // Check for requirement coverage balance
    const priorities = requirements.requirements.map(r => r.priority);
    const criticalCount = priorities.filter(p => p === 'critical').length;
    const highCount = priorities.filter(p => p === 'high').length;
    
    if (criticalCount > requirements.requirements.length * 0.5) {
      result.warnings.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: 'Too many critical requirements. Consider if all are truly critical.',
        rule: 'priority-balance'
      });
    }

    if (criticalCount === 0 && highCount === 0 && requirements.requirements.length > 2) {
      result.warnings.push({
        file: 'requirements.md',
        line: 1,
        column: 1,
        message: 'No high or critical priority requirements. Consider prioritizing key features.',
        rule: 'priority-balance'
      });
    }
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

  private isTestable(text: string): boolean {
    // Check for measurable/verifiable terms
    const testableIndicators = [
      'shall', 'must', 'will',
      'display', 'show', 'return', 'create', 'update', 'delete',
      'within', 'less than', 'greater than', 'equal to',
      'success', 'fail', 'error', 'valid', 'invalid'
    ];

    const lowerText = text.toLowerCase();
    return testableIndicators.some(indicator => lowerText.includes(indicator));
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

  private calculateStoryLine(index: number): number {
    // Rough estimate of line number based on story index
    // Introduction + header + previous stories
    return 5 + (index * 8); // Approximate lines per story
  }
}