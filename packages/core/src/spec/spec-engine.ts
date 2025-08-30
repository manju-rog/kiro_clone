import { 
  SpecEngine as ISpecEngine,
  RequirementsDoc, 
  DesignDoc, 
  TaskGraph, 
  RepoContext, 
  Result, 
  ValidationResult,
  ModelRouter
} from '../types/index.js';
import { RequirementsGenerator } from './requirements-generator.js';
import { DesignGenerator } from './design-generator.js';
import { TaskGenerator } from './task-generator.js';
import { RequirementsValidator } from './validators/requirements-validator.js';
import { DesignValidator } from './validators/design-validator.js';
import { TaskValidator } from './validators/task-validator.js';

export class SpecEngine implements ISpecEngine {
  private requirementsGenerator: RequirementsGenerator;
  private designGenerator: DesignGenerator;
  private taskGenerator: TaskGenerator;
  private requirementsValidator: RequirementsValidator;
  private designValidator: DesignValidator;
  private taskValidator: TaskValidator;

  constructor(private modelRouter: ModelRouter) {
    this.requirementsGenerator = new RequirementsGenerator(modelRouter);
    this.designGenerator = new DesignGenerator(modelRouter);
    this.taskGenerator = new TaskGenerator(modelRouter);
    this.requirementsValidator = new RequirementsValidator();
    this.designValidator = new DesignValidator();
    this.taskValidator = new TaskValidator();
  }

  async generateRequirements(
    prompt: string, 
    context: RepoContext
  ): Promise<Result<RequirementsDoc>> {
    try {
      return await this.requirementsGenerator.generateRequirements(prompt, context);
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Requirements generation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async generateDesign(
    requirements: RequirementsDoc, 
    context: RepoContext
  ): Promise<Result<DesignDoc>> {
    try {
      // Validate requirements first
      const requirementsValidation = await this.validateRequirements(requirements);
      if (!requirementsValidation.success) {
        return { success: false, error: requirementsValidation.error };
      }

      if (!requirementsValidation.data.isValid) {
        const criticalErrors = requirementsValidation.data.errors.filter(e => e.severity === 'error');
        if (criticalErrors.length > 0) {
          return { 
            success: false, 
            error: new Error(`Requirements validation failed: ${criticalErrors[0].message}`) 
          };
        }
      }

      return await this.designGenerator.generateDesign(requirements, context);
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Design generation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async generateTasks(
    design: DesignDoc, 
    context: RepoContext
  ): Promise<Result<TaskGraph>> {
    try {
      // Validate design first
      const designValidation = await this.validateDesign(design);
      if (!designValidation.success) {
        return { success: false, error: designValidation.error };
      }

      if (!designValidation.data.isValid) {
        const criticalErrors = designValidation.data.errors.filter(e => e.severity === 'error');
        if (criticalErrors.length > 0) {
          return { 
            success: false, 
            error: new Error(`Design validation failed: ${criticalErrors[0].message}`) 
          };
        }
      }

      return await this.taskGenerator.generateTasks(design, context);
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Task generation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async validateRequirements(requirements: RequirementsDoc): Promise<Result<ValidationResult>> {
    try {
      return await this.requirementsValidator.validateRequirements(requirements);
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Requirements validation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async validateDesign(design: DesignDoc): Promise<Result<ValidationResult>> {
    try {
      return await this.designValidator.validateDesign(design);
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Design validation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async validateTasks(tasks: TaskGraph): Promise<Result<ValidationResult>> {
    try {
      return await this.taskValidator.validateTasks(tasks);
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Task validation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  // Additional utility methods for the complete spec workflow

  async refineRequirements(
    requirements: RequirementsDoc,
    refinementFocus: string
  ): Promise<Result<RequirementsDoc>> {
    try {
      return await this.requirementsGenerator.refineRequirements(requirements, refinementFocus);
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Requirements refinement failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async refineDesign(
    design: DesignDoc,
    refinementFocus: string
  ): Promise<Result<DesignDoc>> {
    try {
      return await this.designGenerator.refineDesign(design, refinementFocus);
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Design refinement failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async refineTasks(
    tasks: TaskGraph,
    refinementFocus: string
  ): Promise<Result<TaskGraph>> {
    try {
      return await this.taskGenerator.refineTasks(tasks, refinementFocus);
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Task refinement failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  // Complete workflow methods

  async generateCompleteSpec(
    prompt: string,
    context: RepoContext
  ): Promise<Result<{
    requirements: RequirementsDoc;
    design: DesignDoc;
    tasks: TaskGraph;
  }>> {
    try {
      // Generate requirements
      const requirementsResult = await this.generateRequirements(prompt, context);
      if (!requirementsResult.success) {
        return { success: false, error: requirementsResult.error };
      }

      // Generate design
      const designResult = await this.generateDesign(requirementsResult.data, context);
      if (!designResult.success) {
        return { success: false, error: designResult.error };
      }

      // Generate tasks
      const tasksResult = await this.generateTasks(designResult.data, context);
      if (!tasksResult.success) {
        return { success: false, error: tasksResult.error };
      }

      return {
        success: true,
        data: {
          requirements: requirementsResult.data,
          design: designResult.data,
          tasks: tasksResult.data
        }
      };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Complete spec generation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async validateCompleteSpec(
    requirements: RequirementsDoc,
    design: DesignDoc,
    tasks: TaskGraph
  ): Promise<Result<{
    requirements: ValidationResult;
    design: ValidationResult;
    tasks: ValidationResult;
    overall: ValidationResult;
  }>> {
    try {
      // Validate each component
      const requirementsValidation = await this.validateRequirements(requirements);
      if (!requirementsValidation.success) {
        return { success: false, error: requirementsValidation.error };
      }

      const designValidation = await this.validateDesign(design);
      if (!designValidation.success) {
        return { success: false, error: designValidation.error };
      }

      const tasksValidation = await this.validateTasks(tasks);
      if (!tasksValidation.success) {
        return { success: false, error: tasksValidation.error };
      }

      // Create overall validation result
      const overallValidation: ValidationResult = {
        isValid: requirementsValidation.data.isValid && 
                 designValidation.data.isValid && 
                 tasksValidation.data.isValid,
        errors: [
          ...requirementsValidation.data.errors,
          ...designValidation.data.errors,
          ...tasksValidation.data.errors
        ],
        warnings: [
          ...requirementsValidation.data.warnings,
          ...designValidation.data.warnings,
          ...tasksValidation.data.warnings
        ],
        linting: [],
        typeChecking: [],
        tests: []
      };

      return {
        success: true,
        data: {
          requirements: requirementsValidation.data,
          design: designValidation.data,
          tasks: tasksValidation.data,
          overall: overallValidation
        }
      };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Complete spec validation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  // Utility methods for spec management

  getSpecSummary(
    requirements: RequirementsDoc,
    design: DesignDoc,
    tasks: TaskGraph
  ): {
    requirementCount: number;
    componentCount: number;
    taskCount: number;
    estimatedHours: number;
    estimatedCost: number;
    criticalPath: string[];
  } {
    return {
      requirementCount: requirements.requirements.length,
      componentCount: design.components.length,
      taskCount: tasks.tasks.length,
      estimatedHours: tasks.metadata.totalEstimatedHours,
      estimatedCost: tasks.metadata.totalEstimatedCost,
      criticalPath: tasks.metadata.criticalPath
    };
  }

  getSpecHealth(
    requirements: RequirementsDoc,
    design: DesignDoc,
    tasks: TaskGraph
  ): {
    completeness: number;
    consistency: number;
    implementability: number;
    overall: number;
  } {
    // Simple heuristic-based health scoring
    const completeness = this.calculateCompleteness(requirements, design, tasks);
    const consistency = this.calculateConsistency(requirements, design, tasks);
    const implementability = this.calculateImplementability(design, tasks);
    const overall = (completeness + consistency + implementability) / 3;

    return {
      completeness,
      consistency,
      implementability,
      overall
    };
  }

  private calculateCompleteness(
    requirements: RequirementsDoc,
    design: DesignDoc,
    tasks: TaskGraph
  ): number {
    let score = 0;
    
    // Check if all requirements have corresponding design elements
    if (requirements.requirements.length > 0 && design.components.length > 0) {
      score += 30;
    }
    
    // Check if all design components have corresponding tasks
    if (design.components.length > 0 && tasks.tasks.length > 0) {
      score += 30;
    }
    
    // Check for testing tasks
    const testingTasks = tasks.tasks.filter(t => t.type === 'testing').length;
    const implementationTasks = tasks.tasks.filter(t => t.type === 'implementation').length;
    if (testingTasks > 0 && implementationTasks > 0) {
      score += 20;
    }
    
    // Check for error handling
    if (design.errorHandling && design.errorHandling.errorTypes.length > 0) {
      score += 10;
    }
    
    // Check for diagrams
    if (design.diagrams && design.diagrams.length > 0) {
      score += 10;
    }
    
    return Math.min(score, 100);
  }

  private calculateConsistency(
    requirements: RequirementsDoc,
    design: DesignDoc,
    tasks: TaskGraph
  ): number {
    let score = 100;
    
    // Check for naming consistency
    const reqNames = requirements.requirements.map(r => r.title.toLowerCase());
    const designNames = design.components.map(c => c.name.toLowerCase());
    const taskNames = tasks.tasks.map(t => t.title.toLowerCase());
    
    // Simple consistency check - if there are overlapping concepts
    const hasOverlap = reqNames.some(name => 
      designNames.some(dName => name.includes(dName) || dName.includes(name)) ||
      taskNames.some(tName => name.includes(tName) || tName.includes(name))
    );
    
    if (!hasOverlap && requirements.requirements.length > 0) {
      score -= 20;
    }
    
    // Check if task requirements reference actual requirements
    const validTaskRefs = tasks.tasks.every(task => 
      task.requirements.length > 0
    );
    
    if (!validTaskRefs) {
      score -= 30;
    }
    
    return Math.max(score, 0);
  }

  private calculateImplementability(design: DesignDoc, tasks: TaskGraph): number {
    let score = 100;
    
    // Check if tasks have reasonable estimates
    const hasReasonableEstimates = tasks.tasks.every(task => 
      task.estimatedHours > 0 && task.estimatedHours <= 40
    );
    
    if (!hasReasonableEstimates) {
      score -= 30;
    }
    
    // Check if there are no circular dependencies
    if (tasks.dependencies) {
      // Simple check - if any task depends on itself
      const hasSelfDeps = tasks.dependencies.some(dep => dep.from === dep.to);
      if (hasSelfDeps) {
        score -= 50;
      }
    }
    
    // Check if all tasks have assigned models
    const hasModelAssignments = tasks.tasks.every(task => 
      task.assignedModel && task.assignedModel.length > 0
    );
    
    if (!hasModelAssignments) {
      score -= 20;
    }
    
    return Math.max(score, 0);
  }
}