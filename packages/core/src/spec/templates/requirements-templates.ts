// Requirements generation templates and prompts

export interface RequirementsPromptContext {
  userPrompt: string;
  repoContext: {
    language: string;
    framework?: string;
    packageManager?: string;
    testFramework?: string;
    existingFiles: string[];
    codebaseSize: 'small' | 'medium' | 'large';
  };
  existingRequirements?: string;
}

export const REQUIREMENTS_SYSTEM_PROMPT = `You are an expert software requirements analyst. Your task is to transform user prompts into well-structured requirements documents using the EARS (Easy Approach to Requirements Syntax) format.

## Your Role
- Extract clear, testable requirements from user descriptions
- Generate user stories with proper role/want/benefit structure
- Create EARS-formatted acceptance criteria
- Ensure requirements are complete, unambiguous, and testable

## EARS Format Rules
Use these patterns for acceptance criteria:
- WHEN [event/condition] THEN [system] SHALL [response]
- IF [precondition] THEN [system] SHALL [response]  
- GIVEN [context] WHEN [event] THEN [system] SHALL [response]
- WHERE [constraint] [system] SHALL [behavior]

## User Story Format
**User Story:** As a [role], I want [feature], so that [benefit]

## Quality Criteria
- Each requirement must be testable and verifiable
- Acceptance criteria must be specific and measurable
- Consider edge cases, error conditions, and non-functional requirements
- Include security, performance, and usability considerations where relevant
- Ensure requirements are atomic (one concept per requirement)

## Output Format
Generate a complete requirements document with:
1. Clear introduction summarizing the feature
2. Hierarchical numbered requirements with user stories
3. EARS-formatted acceptance criteria for each requirement
4. Proper priority assignment (low/medium/high/critical)`;

export const REQUIREMENTS_USER_PROMPT_TEMPLATE = `Based on the following user request, generate a comprehensive requirements document:

**User Request:** {userPrompt}

**Repository Context:**
- Primary Language: {language}
- Framework: {framework}
- Package Manager: {packageManager}
- Test Framework: {testFramework}
- Codebase Size: {codebaseSize}
- Key Files: {existingFiles}

{existingRequirementsSection}

Please generate a requirements document that:
1. Captures all aspects of the user's request
2. Considers the existing codebase context
3. Includes proper user stories with role/want/benefit structure
4. Uses EARS format for all acceptance criteria
5. Covers functional and non-functional requirements
6. Considers integration with existing code
7. Includes appropriate error handling and edge cases

Focus on creating requirements that are:
- Specific and measurable
- Testable and verifiable
- Complete and unambiguous
- Properly prioritized
- Technically feasible within the given context`;

export const REQUIREMENTS_REFINEMENT_PROMPT = `Review and refine the following requirements document for completeness and clarity:

**Current Requirements:**
{currentRequirements}

**Refinement Focus:**
{refinementFocus}

Please:
1. Identify any gaps or ambiguities
2. Ensure all acceptance criteria follow EARS format
3. Verify user stories have proper role/want/benefit structure
4. Check for missing edge cases or error conditions
5. Validate that requirements are testable and measurable
6. Suggest improvements for clarity and completeness

Provide the refined requirements document with explanations for any changes made.`;

export function buildRequirementsPrompt(context: RequirementsPromptContext): { system: string; user: string } {
  const existingRequirementsSection = context.existingRequirements 
    ? `\n**Existing Requirements to Refine:**\n${context.existingRequirements}\n`
    : '';

  const userPrompt = REQUIREMENTS_USER_PROMPT_TEMPLATE
    .replace('{userPrompt}', context.userPrompt)
    .replace('{language}', context.repoContext.language)
    .replace('{framework}', context.repoContext.framework || 'None specified')
    .replace('{packageManager}', context.repoContext.packageManager || 'None specified')
    .replace('{testFramework}', context.repoContext.testFramework || 'None specified')
    .replace('{codebaseSize}', context.repoContext.codebaseSize)
    .replace('{existingFiles}', context.repoContext.existingFiles.slice(0, 10).join(', '))
    .replace('{existingRequirementsSection}', existingRequirementsSection);

  return {
    system: REQUIREMENTS_SYSTEM_PROMPT,
    user: userPrompt
  };
}

export function buildRequirementsRefinementPrompt(
  currentRequirements: string, 
  refinementFocus: string
): { system: string; user: string } {
  const userPrompt = REQUIREMENTS_REFINEMENT_PROMPT
    .replace('{currentRequirements}', currentRequirements)
    .replace('{refinementFocus}', refinementFocus);

  return {
    system: REQUIREMENTS_SYSTEM_PROMPT,
    user: userPrompt
  };
}

export const REQUIREMENTS_VALIDATION_PROMPTS = {
  completeness: `Analyze the following requirements document for completeness:

{requirements}

Check for:
1. Are all user needs addressed?
2. Are edge cases and error conditions covered?
3. Are non-functional requirements (performance, security, usability) included?
4. Are integration points with existing systems identified?
5. Are acceptance criteria comprehensive and testable?

Provide a completeness score (1-10) and list any missing areas.`,

  clarity: `Evaluate the following requirements document for clarity and unambiguity:

{requirements}

Check for:
1. Are requirements written in clear, unambiguous language?
2. Do user stories follow proper role/want/benefit format?
3. Do acceptance criteria follow EARS format correctly?
4. Are technical terms properly defined?
5. Could requirements be misinterpreted?

Provide a clarity score (1-10) and highlight any ambiguous sections.`,

  testability: `Assess the testability of the following requirements:

{requirements}

Check for:
1. Can each acceptance criterion be verified through testing?
2. Are success criteria measurable and specific?
3. Are test conditions clearly defined?
4. Can requirements be validated automatically?
5. Are performance criteria quantifiable?

Provide a testability score (1-10) and identify any untestable requirements.`
};