import { 
  TaskGraph, 
  Task, 
  TaskDependency, 
  TaskEstimate, 
  DesignDoc, 
  RepoContext, 
  Result, 
  ModelRequest,
  ModelRouter,
  ValidationResult,
  ModelPolicy
} from '../types/index.js';
import { 
  TaskPromptContext, 
  buildTaskPrompt, 
  buildTaskRefinementPrompt,
  TASK_VALIDATION_PROMPTS
} from './templates/task-templates.js';

export class TaskGenerator {
  constructor(private modelRouter: ModelRouter) {}

  async generateTasks(
    design: DesignDoc, 
    repoContext: RepoContext
  ): Promise<Result<TaskGraph>> {
    try {
      const promptContext: TaskPromptContext = {
        design,
        repoContext
      };

      const { system, user } = buildTaskPrompt(promptContext);

      const modelRequest: ModelRequest = {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        options: {
          model: 'claude-3-5-sonnet-20241022',
          maxTokens: 8000,
          temperature: 0.1
        },
        taskType: 'task_generation',
        priority: 'normal'
      };

      const response = await this.modelRouter.route(modelRequest);
      if (!response.success) {
        return { success: false, error: response.error };
      }

      const taskGraph = await this.parseTasksFromText(
        response.data.response.content,
        design
      );

      if (!taskGraph.success) {
        return taskGraph;
      }

      return { success: true, data: taskGraph.data };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to generate tasks: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async refineTasks(
    currentTasks: TaskGraph,
    refinementFocus: string
  ): Promise<Result<TaskGraph>> {
    try {
      const currentText = this.formatTasksAsMarkdown(currentTasks);
      const { system, user } = buildTaskRefinementPrompt(currentText, refinementFocus);

      const modelRequest: ModelRequest = {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        options: {
          model: 'claude-3-5-sonnet-20241022',
          maxTokens: 8000,
          temperature: 0.1
        },
        taskType: 'task_refinement',
        priority: 'normal'
      };

      const response = await this.modelRouter.route(modelRequest);
      if (!response.success) {
        return { success: false, error: response.error };
      }

      const refinedTasks = await this.parseTasksFromText(
        response.data.response.content,
        { metadata: currentTasks.metadata } as DesignDoc
      );

      if (!refinedTasks.success) {
        return refinedTasks;
      }

      return { success: true, data: refinedTasks.data };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to refine tasks: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  async validateTasks(
    tasks: TaskGraph, 
    originalDesign: DesignDoc
  ): Promise<Result<ValidationResult>> {
    try {
      const tasksText = this.formatTasksAsMarkdown(tasks);
      const designText = this.formatDesignForValidation(originalDesign);
      
      const validationResults: ValidationResult = {
        isValid: true,
        errors: [],
        warnings: [],
        linting: [],
        typeChecking: [],
        tests: []
      };

      // Validate coverage
      const coverageResult = await this.validateAspect(
        tasksText, 
        TASK_VALIDATION_PROMPTS.coverage.replace('{design}', designText)
      );
      
      // Validate dependencies
      const dependencyResult = await this.validateAspect(
        tasksText,
        TASK_VALIDATION_PROMPTS.dependencies
      );

      // Validate feasibility
      const feasibilityResult = await this.validateAspect(
        tasksText,
        TASK_VALIDATION_PROMPTS.feasibility
      );

      // Process validation results
      this.processValidationResult(coverageResult, 'coverage', validationResults);
      this.processValidationResult(dependencyResult, 'dependencies', validationResults);
      this.processValidationResult(feasibilityResult, 'feasibility', validationResults);

      // Validate structure
      const structureValidation = this.validateTaskStructure(tasks);
      if (!structureValidation.success) {
        validationResults.errors.push({
          file: 'tasks.md',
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
        error: new Error(`Failed to validate tasks: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }  
private async validateAspect(
    tasksText: string, 
    prompt: string
  ): Promise<Result<{ score: number; issues: string[] }>> {
    try {
      const modelRequest: ModelRequest = {
        messages: [
          { role: 'user', content: prompt.replace('{tasks}', tasksText) }
        ],
        options: {
          model: 'claude-3-5-sonnet-20241022',
          maxTokens: 1000,
          temperature: 0.1
        },
        taskType: 'task_validation',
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
          file: 'tasks.md',
          line: 1,
          column: 1,
          message: `${aspect} score: ${result.data.score}/10. ${result.data.issues.join('; ')}`,
          rule: aspect,
          severity: 'error'
        });
        validationResults.isValid = false;
      } else if (result.data.score < 8) {
        validationResults.warnings.push({
          file: 'tasks.md',
          line: 1,
          column: 1,
          message: `${aspect} score: ${result.data.score}/10. ${result.data.issues.join('; ')}`,
          rule: aspect
        });
      }
    }
  }

  private validateTaskStructure(tasks: TaskGraph): Result<void> {
    if (!tasks.tasks || tasks.tasks.length === 0) {
      return { success: false, error: new Error('Task graph must contain at least one task') };
    }

    // Validate each task
    for (const [index, task] of tasks.tasks.entries()) {
      if (!task.id || !task.title || !task.description) {
        return { 
          success: false, 
          error: new Error(`Task ${index + 1} missing required fields (id, title, description)`) 
        };
      }

      if (!task.type || !['implementation', 'testing', 'documentation', 'refactoring'].includes(task.type)) {
        return { 
          success: false, 
          error: new Error(`Task ${task.title} has invalid type: ${task.type}`) 
        };
      }

      if (task.estimatedHours <= 0) {
        return { 
          success: false, 
          error: new Error(`Task ${task.title} must have positive estimated hours`) 
        };
      }

      if (!task.requirements || task.requirements.length === 0) {
        return { 
          success: false, 
          error: new Error(`Task ${task.title} must reference at least one requirement`) 
        };
      }
    }

    // Validate dependencies
    if (tasks.dependencies) {
      for (const dep of tasks.dependencies) {
        const fromExists = tasks.tasks.some(t => t.id === dep.from);
        const toExists = tasks.tasks.some(t => t.id === dep.to);
        
        if (!fromExists || !toExists) {
          return { 
            success: false, 
            error: new Error(`Invalid dependency: ${dep.from} -> ${dep.to}`) 
          };
        }
      }

      // Check for circular dependencies
      const circularCheck = this.detectCircularDependencies(tasks.tasks, tasks.dependencies);
      if (!circularCheck.success) {
        return circularCheck;
      }
    }

    return { success: true, data: undefined };
  }

  private detectCircularDependencies(tasks: Task[], dependencies: TaskDependency[]): Result<void> {
    const graph = new Map<string, string[]>();
    
    // Build adjacency list
    for (const task of tasks) {
      graph.set(task.id, []);
    }
    
    for (const dep of dependencies) {
      const deps = graph.get(dep.from) || [];
      deps.push(dep.to);
      graph.set(dep.from, deps);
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

  private async parseTasksFromText(
    text: string, 
    design: DesignDoc
  ): Promise<Result<TaskGraph>> {
    try {
      const tasks: Task[] = [];
      const dependencies: TaskDependency[] = [];
      const estimates: TaskEstimate[] = [];
      const modelPolicies: ModelPolicy[] = [];

      // Parse tasks from markdown checkbox format
      const taskMatches = text.matchAll(/^- \[[ x]\] (\d+(?:\.\d+)?)\.\s*(.+?)$/gm);
      
      for (const match of taskMatches) {
        const taskNumber = match[1];
        const taskTitle = match[2].trim();
        
        // Find the task details section
        const taskDetailsRegex = new RegExp(
          `- \\[[ x]\\] ${taskNumber.replace('.', '\\.')}\\. ${taskTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\n([\\s\\S]*?)(?=\\n- \\[[ x]\\]|$)`,
          'm'
        );
        
        const detailsMatch = text.match(taskDetailsRegex);
        const details = detailsMatch ? detailsMatch[1] : '';
        
        const task = this.parseTaskDetails(taskNumber, taskTitle, details);
        tasks.push(task);

        // Extract estimates
        const estimate = this.extractTaskEstimate(task, details);
        estimates.push(estimate);

        // Extract dependencies
        const taskDeps = this.extractTaskDependencies(task, details);
        dependencies.push(...taskDeps);
      }

      // Generate model policies based on task types
      modelPolicies.push(...this.generateModelPolicies());

      // Calculate metadata
      const totalEstimatedHours = estimates.reduce((sum, est) => sum + est.estimatedTokens / 1000, 0);
      const totalEstimatedCost = estimates.reduce((sum, est) => sum + est.estimatedCostUSD, 0);
      const criticalPath = this.calculateCriticalPath(tasks, dependencies);
      const parallelizable = this.identifyParallelizableTasks(tasks, dependencies);

      const taskGraph: TaskGraph = {
        tasks,
        dependencies,
        estimates,
        modelPolicies,
        metadata: {
          totalEstimatedHours,
          totalEstimatedCost,
          criticalPath,
          parallelizable
        }
      };

      return { success: true, data: taskGraph };
    } catch (error) {
      return { 
        success: false, 
        error: new Error(`Failed to parse tasks: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
  }

  private parseTaskDetails(taskNumber: string, title: string, details: string): Task {
    // Extract description
    const descLines = details.split('\n').filter(line => 
      !line.trim().startsWith('-') && 
      !line.trim().startsWith('_') &&
      line.trim().length > 0
    );
    const description = descLines.join(' ').trim() || title;

    // Extract requirements references
    const reqMatch = details.match(/_Requirements?:\s*([^_\n]+)/i);
    const requirements = reqMatch ? 
      reqMatch[1].split(',').map(r => r.trim()) : 
      [`requirement-${taskNumber}`];

    // Determine task type
    const type = this.determineTaskType(title, description);

    // Extract estimated hours (default based on complexity)
    const hoursMatch = details.match(/(\d+(?:\.\d+)?)\s*hours?/i);
    const estimatedHours = hoursMatch ? parseFloat(hoursMatch[1]) : this.estimateHours(type, description);

    // Extract assigned model
    const modelMatch = details.match(/Model:\s*([^\n]+)/i);
    const assignedModel = modelMatch ? modelMatch[1].trim() : this.assignModel(type);

    return {
      id: `task-${taskNumber.replace('.', '-')}`,
      title,
      description,
      type,
      status: 'not_started',
      priority: this.determinePriority(title, description),
      estimatedHours,
      assignedModel,
      requirements,
      dependencies: [], // Will be populated separately
      artifacts: [],
      createdAt: new Date(),
      updatedAt: new Date()
    };
  }

  private determineTaskType(title: string, description: string): Task['type'] {
    const text = (title + ' ' + description).toLowerCase();
    
    if (text.includes('test') || text.includes('spec')) {
      return 'testing';
    } else if (text.includes('refactor') || text.includes('optimize') || text.includes('improve')) {
      return 'refactoring';
    } else if (text.includes('document') || text.includes('comment')) {
      return 'documentation';
    } else {
      return 'implementation';
    }
  }

  private determinePriority(title: string, description: string): Task['priority'] {
    const text = (title + ' ' + description).toLowerCase();
    
    if (text.includes('critical') || text.includes('core') || text.includes('foundation')) {
      return 'critical';
    } else if (text.includes('important') || text.includes('key') || text.includes('main')) {
      return 'high';
    } else if (text.includes('optional') || text.includes('nice') || text.includes('enhancement')) {
      return 'low';
    } else {
      return 'medium';
    }
  }

  private estimateHours(type: Task['type'], description: string): number {
    const complexity = this.assessComplexity(description);
    
    const baseHours = {
      implementation: { low: 2, medium: 4, high: 8 },
      testing: { low: 1, medium: 2, high: 4 },
      refactoring: { low: 1, medium: 3, high: 6 },
      documentation: { low: 0.5, medium: 1, high: 2 }
    };

    return baseHours[type][complexity];
  }

  private assessComplexity(description: string): 'low' | 'medium' | 'high' {
    const text = description.toLowerCase();
    
    if (text.includes('complex') || text.includes('advanced') || text.includes('integration')) {
      return 'high';
    } else if (text.includes('multiple') || text.includes('coordinate') || text.includes('manage')) {
      return 'medium';
    } else {
      return 'low';
    }
  }

  private assignModel(type: Task['type']): string {
    const modelAssignments = {
      implementation: 'claude-3-5-sonnet-20241022',
      testing: 'claude-3-haiku-20240307',
      refactoring: 'gpt-4o',
      documentation: 'claude-3-haiku-20240307'
    };

    return modelAssignments[type];
  }

  private extractTaskEstimate(task: Task, details: string): TaskEstimate {
    // Estimate tokens based on task complexity
    const baseTokens = {
      implementation: 2000,
      testing: 1000,
      refactoring: 1500,
      documentation: 500
    };

    const complexity = this.assessComplexity(task.description);
    const multiplier = { low: 0.5, medium: 1, high: 2 }[complexity];
    
    const estimatedTokens = baseTokens[task.type] * multiplier;
    const estimatedCostUSD = estimatedTokens * 0.00001; // Rough estimate

    return {
      taskId: task.id,
      estimatedTokens,
      estimatedCostUSD,
      complexity,
      confidence: 0.8
    };
  }

  private extractTaskDependencies(task: Task, details: string): TaskDependency[] {
    const dependencies: TaskDependency[] = [];
    
    // Look for dependency patterns in details
    const depMatches = details.matchAll(/depends?\s+on\s+task\s+(\d+(?:\.\d+)?)/gi);
    
    for (const match of depMatches) {
      const depTaskNumber = match[1];
      dependencies.push({
        from: task.id,
        to: `task-${depTaskNumber.replace('.', '-')}`,
        type: 'depends_on'
      });
    }

    return dependencies;
  }

  private generateModelPolicies(): ModelPolicy[] {
    return [
      {
        taskType: 'implementation',
        primaryModel: 'claude-3-5-sonnet-20241022',
        fallbackModels: ['gpt-4o', 'claude-3-haiku-20240307'],
        constraints: {
          maxTokens: 4000,
          timeoutMs: 30000,
          costBudgetUSD: 0.1
        }
      },
      {
        taskType: 'testing',
        primaryModel: 'claude-3-haiku-20240307',
        fallbackModels: ['gpt-4o-mini', 'claude-3-5-sonnet-20241022'],
        constraints: {
          maxTokens: 2000,
          timeoutMs: 20000,
          costBudgetUSD: 0.05
        }
      },
      {
        taskType: 'refactoring',
        primaryModel: 'gpt-4o',
        fallbackModels: ['claude-3-5-sonnet-20241022'],
        constraints: {
          maxTokens: 3000,
          timeoutMs: 25000,
          costBudgetUSD: 0.08
        }
      },
      {
        taskType: 'documentation',
        primaryModel: 'claude-3-haiku-20240307',
        fallbackModels: ['gpt-4o-mini'],
        constraints: {
          maxTokens: 1500,
          timeoutMs: 15000,
          costBudgetUSD: 0.03
        }
      }
    ];
  }

  private calculateCriticalPath(tasks: Task[], dependencies: TaskDependency[]): string[] {
    // Simplified critical path calculation
    // In a real implementation, this would use proper CPM algorithm
    const taskMap = new Map(tasks.map(t => [t.id, t]));
    const dependencyMap = new Map<string, string[]>();
    
    // Build dependency map
    for (const task of tasks) {
      dependencyMap.set(task.id, []);
    }
    
    for (const dep of dependencies) {
      const deps = dependencyMap.get(dep.from) || [];
      deps.push(dep.to);
      dependencyMap.set(dep.from, deps);
    }

    // Find longest path (simplified)
    const visited = new Set<string>();
    let longestPath: string[] = [];

    const dfs = (taskId: string, currentPath: string[]): string[] => {
      if (visited.has(taskId)) return currentPath;
      
      visited.add(taskId);
      const newPath = [...currentPath, taskId];
      
      const dependencies = dependencyMap.get(taskId) || [];
      if (dependencies.length === 0) {
        return newPath;
      }

      let maxPath = newPath;
      for (const depId of dependencies) {
        const path = dfs(depId, newPath);
        if (path.length > maxPath.length) {
          maxPath = path;
        }
      }

      return maxPath;
    };

    for (const task of tasks) {
      visited.clear();
      const path = dfs(task.id, []);
      if (path.length > longestPath.length) {
        longestPath = path;
      }
    }

    return longestPath;
  }

  private identifyParallelizableTasks(tasks: Task[], dependencies: TaskDependency[]): string[][] {
    // Group tasks that can be executed in parallel
    const dependencyMap = new Map<string, string[]>();
    
    for (const task of tasks) {
      dependencyMap.set(task.id, []);
    }
    
    for (const dep of dependencies) {
      const deps = dependencyMap.get(dep.to) || [];
      deps.push(dep.from);
      dependencyMap.set(dep.to, deps);
    }

    const parallelGroups: string[][] = [];
    const processed = new Set<string>();

    for (const task of tasks) {
      if (processed.has(task.id)) continue;

      const group = [task.id];
      processed.add(task.id);

      // Find tasks with same dependencies
      for (const otherTask of tasks) {
        if (processed.has(otherTask.id)) continue;

        const taskDeps = dependencyMap.get(task.id) || [];
        const otherDeps = dependencyMap.get(otherTask.id) || [];

        if (this.arraysEqual(taskDeps.sort(), otherDeps.sort())) {
          group.push(otherTask.id);
          processed.add(otherTask.id);
        }
      }

      if (group.length > 1) {
        parallelGroups.push(group);
      }
    }

    return parallelGroups;
  }

  private arraysEqual(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((val, i) => val === b[i]);
  }

  private formatTasksAsMarkdown(tasks: TaskGraph): string {
    let markdown = `# Implementation Plan\n\n`;
    
    tasks.tasks.forEach(task => {
      const taskNumber = task.id.replace('task-', '').replace('-', '.');
      const status = task.status === 'completed' ? 'x' : ' ';
      
      markdown += `- [${status}] ${taskNumber}. ${task.title}\n`;
      markdown += `  - ${task.description}\n`;
      markdown += `  - Type: ${task.type}\n`;
      markdown += `  - Estimated Hours: ${task.estimatedHours}\n`;
      markdown += `  - Model: ${task.assignedModel}\n`;
      markdown += `  - Requirements: ${task.requirements.join(', ')}\n`;
      
      if (task.dependencies.length > 0) {
        markdown += `  - Dependencies: ${task.dependencies.join(', ')}\n`;
      }
      
      markdown += '\n';
    });

    return markdown;
  }

  private formatDesignForValidation(design: DesignDoc): string {
    return `Design: ${design.metadata.name}\nComponents: ${design.components.length}\nDiagrams: ${design.diagrams.length}`;
  }

  private generateId(): string {
    return Math.random().toString(36).substr(2, 9);
  }
}