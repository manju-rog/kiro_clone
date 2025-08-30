import { 
  TaskGraph, 
  Task, 
  TaskDependency, 
  ValidationResult, 
  ValidationError, 
  ValidationWarning,
  Result 
} from '../../types/index.js';

export class TaskValidator {
  
  async validateTasks(tasks: TaskGraph): Promise<Result<ValidationResult>> {
    try {
      const result: ValidationResult = {
        isValid: true,
        errors: [],
        warnings: [],
        linting: [],
        typeChecking: [],
        tests: []
      };

      // Validate task graph structure
      this.validateTaskGraphStructure(tasks, result);
      
      // Validate individual tasks
      tasks.tasks.forEach((task, index) => {
        this.validateTask(task, index, result);
      });

      // Validate dependencies
      this.validateDependencies(tasks, result);
      
      // Validate estimates
      this.validateEstimates(tasks, result);
      
      // Validate model policies
      this.validateModelPolicies(tasks, result);

      // Validate completeness and coverage
      this.validateCompleteness(tasks, result);

      // Set overall validity
      result.isValid = result.errors.length === 0;

      return { success: true, data: result };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Task validation failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private validateTaskGraphStructure(tasks: TaskGraph, result: ValidationResult): void {
    // Check required fields
    if (!tasks.tasks || tasks.tasks.length === 0) {
      result.errors.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: 'Task graph must contain at least one task',
        rule: 'task-graph-structure',
        severity: 'error'
      });
    }

    if (!tasks.dependencies) {
      result.warnings.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: 'Task graph should define dependencies between tasks',
        rule: 'task-dependencies'
      });
    }

    if (!tasks.estimates || tasks.estimates.length !== tasks.tasks.length) {
      result.warnings.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: 'All tasks should have effort estimates',
        rule: 'task-estimates'
      });
    }

    if (!tasks.modelPolicies || tasks.modelPolicies.length === 0) {
      result.warnings.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: 'Task graph should define model policies for different task types',
        rule: 'model-policies'
      });
    }

    // Check metadata
    if (!tasks.metadata) {
      result.warnings.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: 'Task graph should include metadata with totals and critical path',
        rule: 'task-metadata'
      });
    }
  }

  private validateTask(task: Task, index: number, result: ValidationResult): void {
    const taskLine = 5 + (index * 8); // Approximate line calculation

    // Validate required fields
    if (!task.id || task.id.trim().length === 0) {
      result.errors.push({
        file: 'tasks.md',
        line: taskLine,
        column: 1,
        message: `Task ${index + 1}: Missing ID`,
        rule: 'task-structure',
        severity: 'error'
      });
    }

    if (!task.title || task.title.trim().length === 0) {
      result.errors.push({
        file: 'tasks.md',
        line: taskLine,
        column: 1,
        message: `Task ${task.id || index + 1}: Missing title`,
        rule: 'task-structure',
        severity: 'error'
      });
    } else if (task.title.length < 10) {
      result.warnings.push({
        file: 'tasks.md',
        line: taskLine,
        column: 1,
        message: `Task ${task.title}: Title is very short. Consider being more descriptive.`,
        rule: 'task-title-length'
      });
    }

    if (!task.description || task.description.trim().length === 0) {
      result.errors.push({
        file: 'tasks.md',
        line: taskLine + 1,
        column: 1,
        message: `Task ${task.title || index + 1}: Missing description`,
        rule: 'task-structure',
        severity: 'error'
      });
    } else if (task.description.length < 20) {
      result.warnings.push({
        file: 'tasks.md',
        line: taskLine + 1,
        column: 1,
        message: `Task ${task.title}: Description is very brief. Consider adding more implementation details.`,
        rule: 'task-description-length'
      });
    }

    // Validate task type
    const validTypes = ['implementation', 'testing', 'documentation', 'refactoring'];
    if (!validTypes.includes(task.type)) {
      result.errors.push({
        file: 'tasks.md',
        line: taskLine + 2,
        column: 1,
        message: `Task ${task.title}: Invalid type '${task.type}'. Must be one of: ${validTypes.join(', ')}`,
        rule: 'task-type',
        severity: 'error'
      });
    }

    // Validate status
    const validStatuses = ['not_started', 'in_progress', 'completed', 'blocked'];
    if (!validStatuses.includes(task.status)) {
      result.errors.push({
        file: 'tasks.md',
        line: taskLine + 3,
        column: 1,
        message: `Task ${task.title}: Invalid status '${task.status}'. Must be one of: ${validStatuses.join(', ')}`,
        rule: 'task-status',
        severity: 'error'
      });
    }

    // Validate priority
    const validPriorities = ['low', 'medium', 'high', 'critical'];
    if (!validPriorities.includes(task.priority)) {
      result.errors.push({
        file: 'tasks.md',
        line: taskLine + 4,
        column: 1,
        message: `Task ${task.title}: Invalid priority '${task.priority}'. Must be one of: ${validPriorities.join(', ')}`,
        rule: 'task-priority',
        severity: 'error'
      });
    }

    // Validate estimated hours
    if (task.estimatedHours <= 0) {
      result.errors.push({
        file: 'tasks.md',
        line: taskLine + 5,
        column: 1,
        message: `Task ${task.title}: Estimated hours must be positive`,
        rule: 'task-estimation',
        severity: 'error'
      });
    } else if (task.estimatedHours > 40) {
      result.warnings.push({
        file: 'tasks.md',
        line: taskLine + 5,
        column: 1,
        message: `Task ${task.title}: Very high estimate (${task.estimatedHours}h). Consider breaking into smaller tasks.`,
        rule: 'task-size'
      });
    }

    // Validate requirements references
    if (!task.requirements || task.requirements.length === 0) {
      result.errors.push({
        file: 'tasks.md',
        line: taskLine + 6,
        column: 1,
        message: `Task ${task.title}: Must reference at least one requirement`,
        rule: 'task-requirements',
        severity: 'error'
      });
    }

    // Validate assigned model
    if (!task.assignedModel) {
      result.warnings.push({
        file: 'tasks.md',
        line: taskLine + 7,
        column: 1,
        message: `Task ${task.title}: Should have an assigned model for execution`,
        rule: 'task-model-assignment'
      });
    }

    // Check for coding focus
    if (!this.isCodeFocusedTask(task)) {
      result.warnings.push({
        file: 'tasks.md',
        line: taskLine,
        column: 1,
        message: `Task ${task.title}: Should focus on coding activities (implementation, testing, refactoring)`,
        rule: 'task-coding-focus'
      });
    }

    // Check for actionability
    if (!this.isActionableTask(task)) {
      result.warnings.push({
        file: 'tasks.md',
        line: taskLine,
        column: 1,
        message: `Task ${task.title}: Description should be more specific and actionable`,
        rule: 'task-actionability'
      });
    }
  }

  private validateDependencies(tasks: TaskGraph, result: ValidationResult): void {
    if (!tasks.dependencies) return;

    const taskIds = new Set(tasks.tasks.map(t => t.id));

    for (const [index, dep] of tasks.dependencies.entries()) {
      const depLine = 100 + index; // Approximate line

      // Validate dependency references
      if (!taskIds.has(dep.from)) {
        result.errors.push({
          file: 'tasks.md',
          line: depLine,
          column: 1,
          message: `Dependency ${index + 1}: Invalid 'from' task ID: ${dep.from}`,
          rule: 'dependency-references',
          severity: 'error'
        });
      }

      if (!taskIds.has(dep.to)) {
        result.errors.push({
          file: 'tasks.md',
          line: depLine,
          column: 1,
          message: `Dependency ${index + 1}: Invalid 'to' task ID: ${dep.to}`,
          rule: 'dependency-references',
          severity: 'error'
        });
      }

      // Validate dependency type
      const validDepTypes = ['blocks', 'depends_on', 'related'];
      if (!validDepTypes.includes(dep.type)) {
        result.errors.push({
          file: 'tasks.md',
          line: depLine,
          column: 1,
          message: `Dependency ${index + 1}: Invalid type '${dep.type}'. Must be one of: ${validDepTypes.join(', ')}`,
          rule: 'dependency-type',
          severity: 'error'
        });
      }

      // Check for self-dependency
      if (dep.from === dep.to) {
        result.errors.push({
          file: 'tasks.md',
          line: depLine,
          column: 1,
          message: `Dependency ${index + 1}: Task cannot depend on itself`,
          rule: 'dependency-self-reference',
          severity: 'error'
        });
      }
    }

    // Check for circular dependencies
    const circularCheck = this.detectCircularDependencies(tasks.tasks, tasks.dependencies);
    if (!circularCheck.success) {
      result.errors.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: circularCheck.error.message,
        rule: 'circular-dependencies',
        severity: 'error'
      });
    }

    // Check for orphaned tasks (no dependencies and not depended upon)
    const dependentTasks = new Set(tasks.dependencies.map(d => d.from));
    const dependencyTasks = new Set(tasks.dependencies.map(d => d.to));
    
    for (const task of tasks.tasks) {
      if (!dependentTasks.has(task.id) && !dependencyTasks.has(task.id) && tasks.tasks.length > 1) {
        result.warnings.push({
          file: 'tasks.md',
          line: 1,
          column: 1,
          message: `Task ${task.title}: Appears to be isolated with no dependencies. Consider if it relates to other tasks.`,
          rule: 'task-isolation'
        });
      }
    }
  }

  private validateEstimates(tasks: TaskGraph, result: ValidationResult): void {
    if (!tasks.estimates) return;

    const taskIds = new Set(tasks.tasks.map(t => t.id));

    for (const [index, estimate] of tasks.estimates.entries()) {
      const estimateLine = 200 + index; // Approximate line

      // Validate task reference
      if (!taskIds.has(estimate.taskId)) {
        result.errors.push({
          file: 'tasks.md',
          line: estimateLine,
          column: 1,
          message: `Estimate ${index + 1}: Invalid task ID: ${estimate.taskId}`,
          rule: 'estimate-references',
          severity: 'error'
        });
      }

      // Validate estimate values
      if (estimate.estimatedTokens <= 0) {
        result.errors.push({
          file: 'tasks.md',
          line: estimateLine,
          column: 1,
          message: `Estimate for ${estimate.taskId}: Token estimate must be positive`,
          rule: 'estimate-values',
          severity: 'error'
        });
      }

      if (estimate.estimatedCostUSD < 0) {
        result.errors.push({
          file: 'tasks.md',
          line: estimateLine,
          column: 1,
          message: `Estimate for ${estimate.taskId}: Cost estimate cannot be negative`,
          rule: 'estimate-values',
          severity: 'error'
        });
      }

      if (estimate.confidence < 0 || estimate.confidence > 1) {
        result.errors.push({
          file: 'tasks.md',
          line: estimateLine,
          column: 1,
          message: `Estimate for ${estimate.taskId}: Confidence must be between 0 and 1`,
          rule: 'estimate-confidence',
          severity: 'error'
        });
      }

      // Validate complexity
      const validComplexities = ['low', 'medium', 'high'];
      if (!validComplexities.includes(estimate.complexity)) {
        result.errors.push({
          file: 'tasks.md',
          line: estimateLine,
          column: 1,
          message: `Estimate for ${estimate.taskId}: Invalid complexity '${estimate.complexity}'. Must be one of: ${validComplexities.join(', ')}`,
          rule: 'estimate-complexity',
          severity: 'error'
        });
      }

      // Warn about low confidence estimates
      if (estimate.confidence < 0.5) {
        result.warnings.push({
          file: 'tasks.md',
          line: estimateLine,
          column: 1,
          message: `Estimate for ${estimate.taskId}: Low confidence (${estimate.confidence}). Consider refining the task definition.`,
          rule: 'estimate-confidence-low'
        });
      }
    }

    // Check for missing estimates
    for (const task of tasks.tasks) {
      const hasEstimate = tasks.estimates.some(e => e.taskId === task.id);
      if (!hasEstimate) {
        result.warnings.push({
          file: 'tasks.md',
          line: 1,
          column: 1,
          message: `Task ${task.title}: Missing effort estimate`,
          rule: 'missing-estimate'
        });
      }
    }
  }

  private validateModelPolicies(tasks: TaskGraph, result: ValidationResult): void {
    if (!tasks.modelPolicies) return;

    const taskTypes = new Set(tasks.tasks.map(t => t.type));

    for (const [index, policy] of tasks.modelPolicies.entries()) {
      const policyLine = 300 + index; // Approximate line

      // Check if policy covers existing task types
      if (!taskTypes.has(policy.taskType as any)) {
        result.warnings.push({
          file: 'tasks.md',
          line: policyLine,
          column: 1,
          message: `Model policy for '${policy.taskType}': No tasks of this type exist`,
          rule: 'policy-coverage'
        });
      }

      // Validate model names (basic check)
      if (!policy.primaryModel || policy.primaryModel.trim().length === 0) {
        result.errors.push({
          file: 'tasks.md',
          line: policyLine,
          column: 1,
          message: `Model policy for '${policy.taskType}': Missing primary model`,
          rule: 'policy-primary-model',
          severity: 'error'
        });
      }

      if (!policy.fallbackModels || policy.fallbackModels.length === 0) {
        result.warnings.push({
          file: 'tasks.md',
          line: policyLine,
          column: 1,
          message: `Model policy for '${policy.taskType}': Should define fallback models`,
          rule: 'policy-fallback-models'
        });
      }

      // Validate constraints
      if (policy.constraints) {
        if (policy.constraints.maxTokens && policy.constraints.maxTokens <= 0) {
          result.errors.push({
            file: 'tasks.md',
            line: policyLine,
            column: 1,
            message: `Model policy for '${policy.taskType}': Max tokens must be positive`,
            rule: 'policy-constraints',
            severity: 'error'
          });
        }

        if (policy.constraints.timeoutMs && policy.constraints.timeoutMs <= 0) {
          result.errors.push({
            file: 'tasks.md',
            line: policyLine,
            column: 1,
            message: `Model policy for '${policy.taskType}': Timeout must be positive`,
            rule: 'policy-constraints',
            severity: 'error'
          });
        }

        if (policy.constraints.costBudgetUSD && policy.constraints.costBudgetUSD < 0) {
          result.errors.push({
            file: 'tasks.md',
            line: policyLine,
            column: 1,
            message: `Model policy for '${policy.taskType}': Cost budget cannot be negative`,
            rule: 'policy-constraints',
            severity: 'error'
          });
        }
      }
    }

    // Check for missing policies
    for (const taskType of taskTypes) {
      const hasPolicy = tasks.modelPolicies.some(p => p.taskType === taskType);
      if (!hasPolicy) {
        result.warnings.push({
          file: 'tasks.md',
          line: 1,
          column: 1,
          message: `Missing model policy for task type: ${taskType}`,
          rule: 'missing-policy'
        });
      }
    }
  }

  private validateCompleteness(tasks: TaskGraph, result: ValidationResult): void {
    // Check task type distribution
    const typeCounts = tasks.tasks.reduce((counts, task) => {
      counts[task.type] = (counts[task.type] || 0) + 1;
      return counts;
    }, {} as Record<string, number>);

    const implementationTasks = typeCounts.implementation || 0;
    const testingTasks = typeCounts.testing || 0;
    const totalTasks = tasks.tasks.length;

    // Check for adequate testing coverage
    const testingRatio = testingTasks / implementationTasks;
    if (testingRatio < 0.5) {
      result.warnings.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: `Low testing coverage: ${testingTasks} test tasks for ${implementationTasks} implementation tasks. Consider adding more tests.`,
        rule: 'testing-coverage'
      });
    }

    // Check for task balance
    if (implementationTasks === 0) {
      result.errors.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: 'No implementation tasks defined. Task graph must include actual coding tasks.',
        rule: 'implementation-required',
        severity: 'error'
      });
    }

    // Check priority distribution
    const priorityCounts = tasks.tasks.reduce((counts, task) => {
      counts[task.priority] = (counts[task.priority] || 0) + 1;
      return counts;
    }, {} as Record<string, number>);

    const criticalTasks = priorityCounts.critical || 0;
    if (criticalTasks > totalTasks * 0.3) {
      result.warnings.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: 'Too many critical priority tasks. Consider if all are truly critical.',
        rule: 'priority-distribution'
      });
    }

    if (criticalTasks === 0 && totalTasks > 5) {
      result.warnings.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: 'No critical priority tasks. Consider identifying key foundational tasks.',
        rule: 'priority-distribution'
      });
    }

    // Check for reasonable task count
    if (totalTasks > 50) {
      result.warnings.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: `Very large number of tasks (${totalTasks}). Consider grouping related tasks or creating phases.`,
        rule: 'task-count'
      });
    }

    if (totalTasks < 3) {
      result.warnings.push({
        file: 'tasks.md',
        line: 1,
        column: 1,
        message: `Very few tasks (${totalTasks}). Consider if the feature needs more detailed breakdown.`,
        rule: 'task-count'
      });
    }
  }

  private isCodeFocusedTask(task: Task): boolean {
    const codingKeywords = [
      'implement', 'create', 'write', 'build', 'develop', 'code',
      'test', 'unit test', 'integration test', 'spec',
      'refactor', 'optimize', 'improve', 'restructure',
      'interface', 'class', 'function', 'method', 'component'
    ];

    const text = (task.title + ' ' + task.description).toLowerCase();
    return codingKeywords.some(keyword => text.includes(keyword));
  }

  private isActionableTask(task: Task): boolean {
    const actionVerbs = [
      'create', 'implement', 'write', 'build', 'develop', 'add',
      'update', 'modify', 'refactor', 'test', 'validate', 'configure'
    ];

    const text = task.description.toLowerCase();
    return actionVerbs.some(verb => text.startsWith(verb) || text.includes(` ${verb} `));
  }

  private detectCircularDependencies(tasks: Task[], dependencies: TaskDependency[]): Result<void> {
    const graph = new Map<string, string[]>();
    
    // Build adjacency list
    for (const task of tasks) {
      graph.set(task.id, []);
    }
    
    for (const dep of dependencies) {
      if (dep.type === 'depends_on' || dep.type === 'blocks') {
        const deps = graph.get(dep.from) || [];
        deps.push(dep.to);
        graph.set(dep.from, deps);
      }
    }

    // DFS to detect cycles
    const visited = new Set<string>();
    const recursionStack = new Set<string>();

    const hasCycle = (nodeId: string): boolean => {
      visited.add(nodeId);
      recursionStack.add(nodeId);

      const neighbors = graph.get(nodeId) || [];
      for (const neighbor of neighbors) {
        if (!visited.has(neighbor)) {
          if (hasCycle(neighbor)) return true;
        } else if (recursionStack.has(neighbor)) {
          return true;
        }
      }

      recursionStack.delete(nodeId);
      return false;
    };

    for (const task of tasks) {
      if (!visited.has(task.id)) {
        if (hasCycle(task.id)) {
          return { 
            success: false, 
            error: new Error('Circular dependency detected in task graph') 
          };
        }
      }
    }

    return { success: true, data: undefined };
  }
}