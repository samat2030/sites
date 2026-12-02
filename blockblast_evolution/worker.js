import { playGame, calcFitness } from "./core.js";

self.onmessage = ({ data }) => {
	try {
		const results = [];
		const seedBase = data.settings.seed === "" || data.settings.seed == null
			? Date.now()
			: Number(data.settings.seed);

		for (let game = 0; game < data.settings.games; game++) {
			const seed = seedBase +
				data.generation * 1000003 +
				data.id * 97 +
				game;

			const result = playGame(data.model, seed, state => {
				self.postMessage({
					type: "state",
					id: data.id,
					game: game + 1,
					state
				});
			});

			results.push(result);
		}

		self.postMessage({
			type: "done",
			id: data.id,
			results,
			metrics: calcFitness(results, data.settings.penalty)
		});
	} catch (error) {
		self.postMessage({
			type: "error",
			id: data.id,
			message: error.message
		});
	}
};
