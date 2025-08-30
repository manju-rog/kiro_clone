import { 
  DesignDoc, 
  ValidationResult, 
  ValidationError, 
  ValidationWarning,
  ComponentSpec,
  DiagramSpec,
  Result 
} from '../../types/index.js';

export class DesignValidator {
  
  async validateDesign(design: DesignDoc): Promise<Result<ValidationResult>> {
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
      this.validateDocumentStructure(design, result);
      
      // Validate architecture section
      this.validateArchitecture(design, result);
      
      // Validate components
      design.components.forEach((component, index) => {
        this.validateComponent(component, index, result);
      });

      // Validate diagrams
      design.diagrams.forEach((diagram, index) => {
        this.validateDiagram(diagram, index, result);
      });

      // Validate completeness
      this.validateCompleteness(design, result);

      // Set overall validity
      result.isValid = result.errors.length === 0;

      return { success: true, data: result };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Design validation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private validateDocumentStructure(design: DesignDoc, result: ValidationResult): void {
    // Check overview
    if (!design.overview || design.overview.trim().length === 0) {
      result.errors.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Design document must have a non-empty overview',
        rule: 'document-structure',
        severity: 'error'
      });
    } else if (design.overview.length < 100) {
      result.warnings.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Overview is quite short. Consider providing more architectural context.',
        rule: 'overview-length'
      });
    }

    // Check required sections
    if (!design.architecture) {
      result.errors.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Design must include an architecture section',
        rule: 'document-structure',
        severity: 'error'
      });
    }

    if (!design.components || design.components.length === 0) {
      result.errors.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Design must define at least one component',
        rule: 'document-structure',
        severity: 'error'
      });
    }

    if (!design.diagrams || design.diagrams.length === 0) {
      result.warnings.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Design should include architectural diagrams for clarity',
        rule: 'diagrams-recommended'
      });
    }

    // Check metadata
    if (!design.metadata) {
      result.errors.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Design document must have metadata',
        rule: 'document-structure',
        severity: 'error'
      });
    }
  }

  private validateArchitecture(design: DesignDoc, result: ValidationResult): void {
    if (!design.architecture) return;

    const arch = design.architecture;

    if (!arch.overview || arch.overview.trim().length === 0) {
      result.errors.push({
        file: 'design.md',
        line: 10, // Approximate line
        column: 1,
        message: 'Architecture section must have an overview',
        rule: 'architecture-structure',
        severity: 'error'
      });
    }

    if (!arch.patterns || arch.patterns.length === 0) {
      result.warnings.push({
        file: 'design.md',
        line: 12,
        column: 1,
        message: 'Consider documenting architectural patterns used',
        rule: 'architecture-patterns'
      });
    }

    if (!arch.constraints || arch.constraints.length === 0) {
      result.warnings.push({
        file: 'design.md',
        line: 15,
        column: 1,
        message: 'Consider documenting architectural constraints',
        rule: 'architecture-constraints'
      });
    }

    // Check for common architectural concerns
    const overviewText = arch.overview.toLowerCase();
    const hasScalabilityMention = overviewText.includes('scalab') || overviewText.includes('scale');
    const hasSecurityMention = overviewText.includes('security') || overviewText.includes('secure');
    const hasPerformanceMention = overviewText.includes('performance') || overviewText.includes('latency');

    if (!hasScalabilityMention) {
      result.warnings.push({
        file: 'design.md',
        line: 10,
        column: 1,
        message: 'Consider addressing scalability in the architecture',
        rule: 'architecture-scalability'
      });
    }

    if (!hasSecurityMention) {
      result.warnings.push({
        file: 'design.md',
        line: 10,
        column: 1,
        message: 'Consider addressing security concerns in the architecture',
        rule: 'architecture-security'
      });
    }
  }

  private validateComponent(component: ComponentSpec, index: number, result: ValidationResult): void {
    const componentLine = 20 + (index * 15); // Approximate line calculation

    // Validate required fields
    if (!component.name || component.name.trim().length === 0) {
      result.errors.push({
        file: 'design.md',
        line: componentLine,
        column: 1,
        message: `Component ${index + 1}: Missing name`,
        rule: 'component-structure',
        severity: 'error'
      });
    }

    if (!component.description || component.description.trim().length === 0) {
      result.errors.push({
        file: 'design.md',
        line: componentLine + 1,
        column: 1,
        message: `Component ${component.name || index + 1}: Missing description`,
        rule: 'component-structure',
        severity: 'error'
      });
    } else if (component.description.length < 20) {
      result.warnings.push({
        file: 'design.md',
        line: componentLine + 1,
        column: 1,
        message: `Component ${component.name}: Description is very brief. Consider adding more detail.`,
        rule: 'component-description-length'
      });
    }

    // Validate responsibilities
    if (!component.responsibilities || component.responsibilities.length === 0) {
      result.errors.push({
        file: 'design.md',
        line: componentLine + 3,
        column: 1,
        message: `Component ${component.name}: Must define at least one responsibility`,
        rule: 'component-responsibilities',
        severity: 'error'
      });
    } else if (component.responsibilities.length > 5) {
      result.warnings.push({
        file: 'design.md',
        line: componentLine + 3,
        column: 1,
        message: `Component ${component.name}: Has many responsibilities. Consider splitting into smaller components.`,
        rule: 'component-single-responsibility'
      });
    }

    // Validate interfaces
    if (!component.interfaces || component.interfaces.length === 0) {
      result.errors.push({
        file: 'design.md',
        line: componentLine + 5,
        column: 1,
        message: `Component ${component.name}: Must define at least one interface`,
        rule: 'component-interfaces',
        severity: 'error'
      });
    } else {
      component.interfaces.forEach((iface, ifaceIndex) => {
        this.validateInterface(iface, component.name, ifaceIndex, componentLine + 6, result);
      });
    }

    // Validate dependencies
    if (component.dependencies && component.dependencies.length > 10) {
      result.warnings.push({
        file: 'design.md',
        line: componentLine + 10,
        column: 1,
        message: `Component ${component.name}: Has many dependencies. Consider reducing coupling.`,
        rule: 'component-coupling'
      });
    }

    // Check for circular dependencies (basic check)
    if (component.dependencies && component.dependencies.includes(component.name)) {
      result.errors.push({
        file: 'design.md',
        line: componentLine + 10,
        column: 1,
        message: `Component ${component.name}: Cannot depend on itself`,
        rule: 'component-circular-dependency',
        severity: 'error'
      });
    }
  }

  private validateInterface(
    iface: any, 
    componentName: string, 
    index: number, 
    line: number, 
    result: ValidationResult
  ): void {
    if (!iface.name || iface.name.trim().length === 0) {
      result.errors.push({
        file: 'design.md',
        line: line + index,
        column: 1,
        message: `Component ${componentName}, Interface ${index + 1}: Missing name`,
        rule: 'interface-structure',
        severity: 'error'
      });
    }

    // Check for proper interface naming convention
    if (iface.name && !iface.name.match(/^[A-Z][a-zA-Z0-9]*$/)) {
      result.warnings.push({
        file: 'design.md',
        line: line + index,
        column: 1,
        message: `Component ${componentName}, Interface ${iface.name}: Should follow PascalCase naming convention`,
        rule: 'interface-naming'
      });
    }

    // Validate methods
    if (iface.methods && iface.methods.length === 0) {
      result.warnings.push({
        file: 'design.md',
        line: line + index,
        column: 1,
        message: `Component ${componentName}, Interface ${iface.name}: Has no methods. Consider if this interface is needed.`,
        rule: 'interface-methods'
      });
    }

    // Check for method naming and structure
    if (iface.methods) {
      iface.methods.forEach((method: any, methodIndex: number) => {
        if (!method.name || !method.returnType) {
          result.errors.push({
            file: 'design.md',
            line: line + index + methodIndex + 1,
            column: 1,
            message: `Component ${componentName}, Interface ${iface.name}, Method ${methodIndex + 1}: Missing name or return type`,
            rule: 'method-structure',
            severity: 'error'
          });
        }
      });
    }
  }

  private validateDiagram(diagram: DiagramSpec, index: number, result: ValidationResult): void {
    const diagramLine = 100 + (index * 20); // Approximate line calculation

    if (!diagram.title || diagram.title.trim().length === 0) {
      result.errors.push({
        file: 'design.md',
        line: diagramLine,
        column: 1,
        message: `Diagram ${index + 1}: Missing title`,
        rule: 'diagram-structure',
        severity: 'error'
      });
    }

    if (!diagram.content || diagram.content.trim().length === 0) {
      result.errors.push({
        file: 'design.md',
        line: diagramLine + 2,
        column: 1,
        message: `Diagram ${diagram.title || index + 1}: Missing content`,
        rule: 'diagram-structure',
        severity: 'error'
      });
    }

    // Validate Mermaid syntax (basic check)
    if (diagram.content && !this.isValidMermaidSyntax(diagram.content)) {
      result.errors.push({
        file: 'design.md',
        line: diagramLine + 2,
        column: 1,
        message: `Diagram ${diagram.title}: Invalid Mermaid syntax`,
        rule: 'diagram-syntax',
        severity: 'error'
      });
    }

    // Check diagram type appropriateness
    if (diagram.type === 'c4' && !diagram.content.includes('C4')) {
      result.warnings.push({
        file: 'design.md',
        line: diagramLine + 2,
        column: 1,
        message: `Diagram ${diagram.title}: Marked as C4 but doesn't contain C4 syntax`,
        rule: 'diagram-type-consistency'
      });
    }
  }

  private validateCompleteness(design: DesignDoc, result: ValidationResult): void {
    // Check for essential architectural elements
    const hasDataModels = design.dataModels && design.dataModels.length > 0;
    const hasErrorHandling = design.errorHandling && design.errorHandling.errorTypes.length > 0;
    const hasTestingStrategy = design.testingStrategy && design.testingStrategy.levels.length > 0;

    if (!hasDataModels) {
      result.warnings.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Consider defining data models if the feature involves data persistence',
        rule: 'completeness-data-models'
      });
    }

    if (!hasErrorHandling) {
      result.warnings.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Consider defining error handling strategy',
        rule: 'completeness-error-handling'
      });
    }

    if (!hasTestingStrategy) {
      result.warnings.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Consider defining testing strategy',
        rule: 'completeness-testing-strategy'
      });
    }

    // Check diagram coverage
    const diagramTypes = design.diagrams.map(d => d.type);
    const hasContextDiagram = diagramTypes.includes('c4');
    const hasSequenceDiagram = diagramTypes.includes('sequence');

    if (!hasContextDiagram && design.components.length > 3) {
      result.warnings.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Consider adding a C4 context diagram for complex designs',
        rule: 'diagram-coverage-context'
      });
    }

    if (!hasSequenceDiagram && design.components.length > 2) {
      result.warnings.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Consider adding sequence diagrams to show component interactions',
        rule: 'diagram-coverage-sequence'
      });
    }

    // Check component balance
    if (design.components.length > 10) {
      result.warnings.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Design has many components. Consider grouping related components or creating subsystems.',
        rule: 'component-count'
      });
    }

    if (design.components.length === 1) {
      result.warnings.push({
        file: 'design.md',
        line: 1,
        column: 1,
        message: 'Design has only one component. Consider if decomposition would improve maintainability.',
        rule: 'component-decomposition'
      });
    }
  }

  private isValidMermaidSyntax(content: string): boolean {
    // Basic Mermaid syntax validation
    const validStarters = [
      'graph', 'flowchart', 'sequenceDiagram', 'classDiagram', 
      'stateDiagram', 'C4Context', 'C4Container', 'C4Component'
    ];

    const lines = content.trim().split('\n');
    if (lines.length === 0) return false;

    const firstLine = lines[0].trim();
    return validStarters.some(starter => firstLine.startsWith(starter));
  }
}