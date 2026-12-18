import {
	AgentWorkflowRunner,
	OmegaRuntime,
	ToolRegistry,
	defineWorkflow,
	inputStep,
	toolStep,
	outputStep,
	tool,
	type AgentWorkflowCheckpoint,
	type RuntimeJournalOptions,
} from "@future-agi/omega-core";

export const roles = [
	"scout",
	"planner",
	"fixer",
	"verifier",
	"publisher",
	"reporter",
] as const;

export type Role = (typeof roles)[number];

export async function runShiftFlow(
	input: string,
	act: (role: Role, packet: string) => Promise<string>,
	save: (cp: AgentWorkflowCheckpoint) => void,
	journal: RuntimeJournalOptions,
	checkpoint?: AgentWorkflowCheckpoint,
) {
	const tools = new ToolRegistry();
	roles.forEach((role) => {
		tools.register(
			tool({
				name: role,
				description: role,
				annotations: { idempotent: role !== "fixer" && role !== "publisher" },
				inputSchema: {
					packet: "string",
				},
				execute: async ({ packet }) => {
					return { packet: await act(role, String(packet)) };
				},
			}),
		);
	});

	const runner = new AgentWorkflowRunner({
		runtime: new OmegaRuntime({ tools }),
		journal,
		maxConcurrency: 1,
		onEvent: (event) => {
			if (event.kind === "workflow.checkpointed" && event.checkpoint) {
				save(event.checkpoint);
			}
		},
	});

	const graph = defineWorkflow({
		id: "nightwatch",
		name: "RepoNightwatch",
		steps: [
			inputStep(),
			...roles.map((role, index) => {
				const previous =
					index === 0
						? "{{input}}"
						: "{{nodes." + roles[index - 1] + ".content.packet}}";
				return toolStep(role, role, { arguments: { packet: previous } });
			}),
			outputStep("final", {
				inputFrom: "nodes.reporter.content.packet",
			}),
		],
	}).workflow;

	if (checkpoint) {
		return runner.resume(
			graph,
			{
				input: checkpoint.state.input,
			},
			{
				checkpoint,
			},
		);
	}

	return runner.run(graph, {
		input,
	});
}
