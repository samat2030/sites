import { playGame, calcFitness } from "./core.js";

self.onmessage = ({ data }) => {
	try {
		const seedBase = data.settings.seed === "" || data.settings.seed == null
			? Date.now()
			: Number(data.settings.seed);
		const seed = seedBase +
			data.generation * 1000003 +
			data.id * 97;

		self.postMessage({ type: "start", id: data.id });
		const result = playGame(data.model, seed, state => {
			self.postMessage({
				type: "state",
				id: data.id,
				state
			});
		});

		self.postMessage({
			type: "done",
			id: data.id,
			results: [result],
			metrics: calcFitness([result], data.settings.penalty)
		});
	} catch (error) {
		self.postMessage({
			type: "error",
			id: data.id,
			message: error.message
		});
	}
};
