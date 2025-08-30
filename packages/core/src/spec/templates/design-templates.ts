// Design document generation templates and prompts

import { RequirementsDoc, RepoContext } from '../../types/index.js';

export interface DesignPromptContext {
  requirements: RequirementsDoc;
  repoContext: RepoContext;
  existingDesign?: string;
}

export const DESIGN_SYSTEM_PROMPT = `You are an expert software architect. Your task is to create comprehensive technical design documents based on requirements.

## Your Role
- Transform requirements into detailed technical designs
- Create architecture diagrams using Mermaid syntax
- Define component interfaces and data models
- Specify error handling and testing strategies
- Ensure designs are implementable and maintainable

## Design Document Structure
1. **Overview**: High-level summary and approach
2. **Architecture**: Patterns, constraints, and decisions
3. **Components**: Detailed component specifications with interfaces
4. **Diagrams**: C4 model diagrams (Context, Container, Component) and sequence diagrams
5. **Data Models**: Entity definitions and relationships
6. **Error Handling**: Error types, strategies, and logging
7. **Testing Strategy**: Test levels, frameworks, and coverage

## Mermaid Diagram Guidelines
- Use C4Context for system context diagrams
- Use C4Container for container/service diagrams  
- Use C4Component for detailed component diagrams
- Use sequenceDiagram for interaction flows
- Include proper titles and clear relationships

## Quality Criteria
- Designs must address all requirements
- Components should have clear responsibilities
- Interfaces must be well-defined with types
- Consider scalability, maintainability, and testability
- Include non-functional aspects (performance, security)`;

export const DESIGN_USER_PROMPT_TEMPLATE = `Based on the following requirements, create a comprehensive technical design:

**Requirements Document:**
{requirements}

**Repository Context:**
- Language: {language}
- Framework: {framework}
- Package Manager: {packageManager}
- Test Framework: {testFramework}
- Git Branch: {gitBranch}

{existingDesignSection}

Create a technical design that:
1. Addresses all requirements systematically
2. Follows {language}/{framework} best practices
3. Includes proper architecture diagrams (C4 model)
4. Defines clear component interfaces and responsibilities
5. Specifies data models and relationships
6. Includes comprehensive error handling strategy
7. Defines testing approach for all components
8. Considers integration with existing codebase
9. Addresses performance and security concerns

Focus on creating a design that is:
- Implementable with the specified technology stack
- Maintainable and extensible
- Well-documented with clear interfaces
- Testable at multiple levels`;

export const DESIGN_REFINEMENT_PROMPT = `Review and enhance the following technical design:

**Current Design:**
{currentDesign}

**Refinement Focus:**
{refinementFocus}

Please:
1. Identify architectural gaps or inconsistencies
2. Enhance component definitions and interfaces
3. Improve diagram clarity and completeness
4. Strengthen error handling and testing strategies
5. Ensure all requirements are properly addressed
6. Add missing technical details or considerations

Provide the enhanced design with explanations for improvements.`;

export const COMPONENT_INTERFACE_TEMPLATE = `
## Component: {componentName}

**Description:** {description}

**Responsibilities:**
{responsibilities}

**Interface:**
\`\`\`typescript
interface {interfaceName} {
{methods}
}
\`\`\`

**Dependencies:** {dependencies}
`;

export const MERMAID_TEMPLATES = {
  c4Context: `
\`\`\`mermaid
C4Context
    title {title}
    
    Person(user, "User", "System user")
    System({systemName}, "{systemTitle}", "{systemDescription}")
    
    {externalSystems}
    
    {relationships}
\`\`\`
`,

  c4Container: `
\`\`\`mermaid
C4Container
    title {title}
    
    {containers}
    
    {databases}
    
    {relationships}
\`\`\`
`,

  c4Component: `
\`\`\`mermaid
C4Component
    title {title}
    
    {components}
    
    {relationships}
\`\`\`
`,

  sequence: `
\`\`\`mermaid
sequenceDiagram
    title {title}
    
    {participants}
    
    {interactions}
\`\`\`
`
};

export function buildDesignPrompt(context: DesignPromptContext): { system: string; user: string } {
  const requirementsText = formatRequirementsForPrompt(context.requirements);
  
  const existingDesignSection = context.existingDesign 
    ? `\n**Existing Design to Enhance:**\n${context.existingDesign}\n`
    : '';

  const userPrompt = DESIGN_USER_PROMPT_TEMPLATE
    .replace('{requirements}', requirementsText)
    .replace('{language}', context.repoContext.language)
    .replace('{framework}', context.repoContext.framework || 'None')
    .replace('{packageManager}', context.repoContext.packageManager || 'None')
    .replace('{testFramework}', context.repoContext.testFramework || 'None')
    .replace('{gitBranch}', context.repoContext.gitBranch)
    .replace('{existingDesignSection}', existingDesignSection);

  return {
    system: DESIGN_SYSTEM_PROMPT,
    user: userPrompt
  };
}

export function buildDesignRefinementPrompt(
  currentDesign: string, 
  refinementFocus: string
): { system: string; user: string } {
  const userPrompt = DESIGN_REFINEMENT_PROMPT
    .replace('{currentDesign}', currentDesign)
    .replace('{refinementFocus}', refinementFocus);

  return {
    system: DESIGN_SYSTEM_PROMPT,
    user: userPrompt
  };
}

function formatRequirementsForPrompt(requirements: RequirementsDoc): string {
  let text = `# ${requirements.metadata.name}\n\n`;
  text += `## Introduction\n${requirements.introduction}\n\n`;
  text += `## Requirements\n\n`;
  
  requirements.requirements.forEach((story, index) => {
    text += `### ${index + 1}. ${story.title} (Priority: ${story.priority})\n`;
    text += `**User Story:** As a ${story.role}, I want ${story.want}, so that ${story.benefit}\n\n`;
    text += `**Acceptance Criteria:**\n`;
    story.acceptanceCriteria.forEach((criteria, i) => {
      text += `${i + 1}. ${criteria.description}\n`;
    });
    text += '\n';
  });
  
  return text;
}

export const DESIGN_VALIDATION_PROMPTS = {
  completeness: `Analyze this technical design for completeness:

{design}

Check for:
1. Are all requirements addressed in the design?
2. Are component responsibilities clearly defined?
3. Are interfaces complete with proper types?
4. Is error handling comprehensively covered?
5. Is the testing strategy adequate?
6. Are diagrams clear and complete?

Provide a completeness score (1-10) and list missing areas.`,

  consistency: `Evaluate this design for internal consistency:

{design}

Check for:
1. Do component interfaces match their usage?
2. Are data models consistent across components?
3. Do diagrams align with component descriptions?
4. Are error handling patterns consistent?
5. Do testing strategies cover all components?

Provide a consistency score (1-10) and highlight inconsistencies.`,

  implementability: `Assess the implementability of this design:

{design}

Check for:
1. Can components be implemented with specified technology?
2. Are interfaces realistic and achievable?
3. Are dependencies manageable?
4. Is the architecture scalable?
5. Are performance considerations adequate?

Provide an implementability score (1-10) and identify concerns.`
};