// Task graph generation templates and prompts

import { DesignDoc, RepoContext } from '../../types/index.js';

export interface TaskPromptContext {
  design: DesignDoc;
  repoContext: RepoContext;
  existingTasks?: string;
}

export const TASK_SYSTEM_PROMPT = `You are an expert software project manager and technical lead. Your task is to break down technical designs into actionable implementation tasks.

## Your Role
- Convert design documents into concrete coding tasks
- Create logical task dependencies and ordering
- Estimate effort and assign appropriate models for each task
- Ensure comprehensive coverage of all design elements
- Focus ONLY on tasks that involve writing, modifying, or testing code

## Task Breakdown Principles
1. **Incremental Development**: Each task should build on previous tasks
2. **Test-Driven Approach**: Prioritize testing tasks alongside implementation
3. **Dependency Management**: Clearly define task dependencies
4. **Atomic Tasks**: Each task should be completable in one session
5. **Coding Focus**: Only include tasks that involve actual code changes

## Task Categories
- **Implementation**: Writing new code, creating components, implementing interfaces
- **Testing**: Writing unit tests, integration tests, test fixtures
- **Refactoring**: Improving existing code structure, performance optimization
- **Documentation**: Code comments, API documentation (in code)

## Excluded Task Types
- User acceptance testing or user feedback gathering
- Deployment to production or staging environments  
- Performance metrics gathering or analysis
- User training or documentation creation
- Business process changes
- Marketing or communication activities

## Task Structure
Each task must include:
- Clear, actionable title
- Specific implementation details
- Referenced requirements from the design
- Estimated effort and complexity
- Appropriate model assignment based on task type
- Clear dependencies on other tasks

## Model Assignment Guidelines
- **Complex reasoning/architecture**: Claude Sonnet, GPT-4
- **Code generation/implementation**: Claude Haiku, GPT-4o
- **Testing/validation**: Local models, Claude Haiku
- **Refactoring/optimization**: GPT-4, Claude Sonnet`;

export const TASK_USER_PROMPT_TEMPLATE = `Based on the following technical design, create a comprehensive implementation task graph:

**Design Document:**
{design}

**Repository Context:**
- Language: {language}
- Framework: {framework}
- Package Manager: {packageManager}
- Test Framework: {testFramework}
- Git Branch: {gitBranch}

{existingTasksSection}

Create an implementation plan that:
1. Breaks down each component into specific coding tasks
2. Includes comprehensive testing tasks for all components
3. Follows incremental development with early validation
4. Establishes clear task dependencies and ordering
5. Assigns appropriate models based on task complexity
6. Estimates effort and complexity for each task
7. Ensures all design elements are covered by tasks
8. Focuses exclusively on coding, testing, and code documentation activities

## Task Requirements:
- Each task must be implementable by a coding agent
- Tasks should reference specific design components or requirements
- Include both implementation and testing tasks
- Provide realistic effort estimates (in hours)
- Assign models based on task type and complexity
- Create logical dependency chains
- Ensure no design element is left unimplemented

## Output Format:
Provide tasks in a numbered checkbox format with:
- Clear, actionable task titles
- Detailed implementation descriptions
- Requirement references
- Effort estimates and model assignments
- Dependency specifications`;

export const TASK_REFINEMENT_PROMPT = `Review and enhance the following task graph:

**Current Tasks:**
{currentTasks}

**Refinement Focus:**
{refinementFocus}

Please:
1. Identify missing tasks or gaps in coverage
2. Improve task descriptions and clarity
3. Optimize task dependencies and ordering
4. Adjust effort estimates and model assignments
5. Ensure all design elements are properly covered
6. Validate that tasks are coding-focused and actionable

Provide the enhanced task graph with explanations for changes.`;

export function buildTaskPrompt(context: TaskPromptContext): { system: string; user: string } {
  const designText = formatDesignForPrompt(context.design);
  
  const existingTasksSection = context.existingTasks 
    ? `\n**Existing Tasks to Enhance:**\n${context.existingTasks}\n`
    : '';

  const userPrompt = TASK_USER_PROMPT_TEMPLATE
    .replace('{design}', designText)
    .replace('{language}', context.repoContext.language)
    .replace('{framework}', context.repoContext.framework || 'None')
    .replace('{packageManager}', context.repoContext.packageManager || 'None')
    .replace('{testFramework}', context.repoContext.testFramework || 'None')
    .replace('{gitBranch}', context.repoContext.gitBranch)
    .replace('{existingTasksSection}', existingTasksSection);

  return {
    system: TASK_SYSTEM_PROMPT,
    user: userPrompt
  };
}

export function buildTaskRefinementPrompt(
  currentTasks: string, 
  refinementFocus: string
): { system: string; user: string } {
  const userPrompt = TASK_REFINEMENT_PROMPT
    .replace('{currentTasks}', currentTasks)
    .replace('{refinementFocus}', refinementFocus);

  return {
    system: TASK_SYSTEM_PROMPT,
    user: userPrompt
  };
}

function formatDesignForPrompt(design: DesignDoc): string {
  let text = `# ${design.metadata.name} Technical Design\n\n`;
  
  text += `## Overview\n${design.overview}\n\n`;
  
  text += `## Architecture\n${design.architecture.overview}\n\n`;
  if (design.architecture.patterns.length > 0) {
    text += `**Patterns:** ${design.architecture.patterns.join(', ')}\n`;
  }
  if (design.architecture.constraints.length > 0) {
    text += `**Constraints:** ${design.architecture.constraints.join(', ')}\n`;
  }
  text += '\n';
  
  text += `## Components\n\n`;
  design.components.forEach(component => {
    text += `### ${component.name}\n`;
    text += `**Description:** ${component.description}\n\n`;
    text += `**Responsibilities:**\n`;
    component.responsibilities.forEach(resp => {
      text += `- ${resp}\n`;
    });
    text += '\n';
    text += `**Interfaces:**\n`;
    component.interfaces.forEach(iface => {
      text += `- ${iface.name}\n`;
    });
    text += '\n';
    if (component.dependencies.length > 0) {
      text += `**Dependencies:** ${component.dependencies.join(', ')}\n\n`;
    }
  });

  if (design.dataModels.length > 0) {
    text += `## Data Models\n\n`;
    design.dataModels.forEach(model => {
      text += `### ${model.name}\n`;
      text += `Properties: ${model.properties.length} defined\n`;
      text += `Relationships: ${model.relationships.length} defined\n\n`;
    });
  }

  if (design.errorHandling.errorTypes.length > 0) {
    text += `## Error Handling\n\n`;
    text += `Error Types: ${design.errorHandling.errorTypes.length} defined\n`;
    text += `Strategies: ${design.errorHandling.strategies.length} defined\n\n`;
  }

  text += `## Testing Strategy\n\n`;
  design.testingStrategy.levels.forEach(level => {
    text += `- ${level.level}: ${level.description} (${level.coverage}% coverage)\n`;
  });
  
  return text;
}

export const TASK_VALIDATION_PROMPTS = {
  coverage: `Analyze this task graph for requirement coverage:

{tasks}

**Original Design:**
{design}

Check for:
1. Are all design components covered by implementation tasks?
2. Are all interfaces and methods implemented?
3. Are data models properly created and tested?
4. Is error handling comprehensively implemented?
5. Are all architectural patterns properly implemented?

Provide a coverage score (1-10) and list any missing areas.`,

  dependencies: `Evaluate this task graph for logical dependencies:

{tasks}

Check for:
1. Are task dependencies realistic and necessary?
2. Can tasks be executed in the specified order?
3. Are there any circular dependencies?
4. Are parallel execution opportunities identified?
5. Is the critical path reasonable?

Provide a dependency score (1-10) and highlight issues.`,

  feasibility: `Assess the feasibility of this task graph:

{tasks}

Check for:
1. Are effort estimates realistic for each task?
2. Are model assignments appropriate for task complexity?
3. Can tasks be completed by coding agents?
4. Are task descriptions clear and actionable?
5. Is the overall timeline reasonable?

Provide a feasibility score (1-10) and identify concerns.`
};