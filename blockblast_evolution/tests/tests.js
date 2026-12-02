import {
	empty,
	canPlace,
	place,
	clear,
	gameOver,
	SHAPES,
	rng,
	deal,
	create,
	forward,
	decode,
	choose,
	observe,
	mutate,
	breed,
	importData,
	playGame,
	evaluateSequential,
	calcFitness
} from "../core.js";

const tests = [];
const test = (name, run) => tests.push([name, run]);
const assert = (condition, message = "assertion failed") => {
	if (!condition) throw Error(message);
};
const equal = (actual, expected, message) => {
	assert(JSON.stringify(actual) === JSON.stringify(expected),
		message || JSON.stringify(actual) + " !== " + JSON.stringify(expected));
};

const expectedShapes = [
	[[0, 0], [0, 1]],
	[[0, 0], [0, 1], [1, 0], [1, 1]],
	[[0, 0]],
	[[0, 0], [0, 1], [0, 2]],
	[[0, 0], [0, 1], [0, 2], [1, 0]],
	[[0, 0], [1, 0], [1, 1], [2, 0]],
	[[0, 0], [0, 1], [0, 2], [1, 0], [2, 0]],
	[[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]],
	[[0, 0], [0, 1], [0, 2], [0, 3]],
	[[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
	[[0, 0], [1, 0]],
	[[0, 0], [1, 0], [2, 0]]
];
const expectedCounts = [2, 4, 1, 3, 4, 4, 5, 9, 4, 5, 2, 3];

test("generator contains exactly the 12 allowed figures", () => {
	assert(SHAPES.length === 12);
	equal(SHAPES.map(shape => shape.cells), expectedShapes);
});

test("all twelve figures have the required cell counts", () => {
	equal(SHAPES.map(shape => shape.cells.length), expectedCounts);
});

test("figures keep their exact orientation without rotations or reflections", () => {
	SHAPES.forEach((shape, index) => equal(shape.cells, expectedShapes[index]));
	assert(SHAPES.every(shape => shape.cells.every(([y, x]) => y >= 0 && x >= 0)));
});

test("visual and neural-input masks use the same shape coordinates", () => {
	for (const shape of SHAPES) {
		const mask = Array.from({ length: 25 }, (_, index) =>
			shape.cells.some(([y, x]) => y * 5 + x === index) ? 1 : 0
		);
		const input = observe(empty(), [shape, null, null]).slice(64, 89);
		equal(input, mask, "network mask differs from visual coordinates for " + shape.id);
	}
});

test("deal returns only references to allowed figures", () => {
	for (let seed = 1; seed <= 200; seed++) {
		for (const shape of deal(empty(), rng(seed))) {
			assert(shape === null || SHAPES.includes(shape));
		}
	}
});

test("seeded generator can produce every allowed figure", () => {
	const seen = new Set();
	for (let seed = 1; seed <= 200; seed++) {
		const batch = deal(empty(), rng(seed));
		assert(batch.length === 3 && batch.every(Boolean));
		batch.forEach(shape => seen.add(shape.id));
	}
	assert(seen.size === 12, "not all twelve allowed figures appeared");
});

test("game over is false while at least one current figure can fit", () => {
	const board = empty();
	board[0][0] = 1;
	assert(!gameOver(board, [SHAPES[0], null, null]));
	assert(gameOver(Array.from({ length: 8 }, () => Array(8).fill(1)), [SHAPES[0], null, null]));
});

test("placement validates board bounds and collisions", () => {
	const board = empty();
	assert(canPlace(board, SHAPES[9], 3, 0));
	assert(!canPlace(board, SHAPES[9], 4, 0));
	board[0][0] = 1;
	assert(!canPlace(board, SHAPES[0], 0, 0));
});

test("row and column are cleared together", () => {
	const board = empty();
	for (let index = 0; index < 8; index++) {
		board[0][index] = 1;
		board[index][1] = 1;
	}
	const result = clear(board);
	assert(result.rows.length === 1 && result.cols.length === 1);
	assert(result.board.flat().every(value => !value));
});

test("full board is recognized as game over", () => {
	const board = Array.from({ length: 8 }, () => Array(8).fill(1));
	assert(gameOver(board, SHAPES));
});

test("network still has 139-128-64-3 architecture", () => {
	const model = create();
	const output = forward(model, Array(139).fill(0));
	assert(output.length === 3);
	assert(output.every(value => value >= 0 && value <= 1));
	assert(decode([1, 1, 1]).figure === 2);
});

test("game loop makes multiple moves and requests a fresh observation each time", () => {
	const model = create();
	const observations = [];
	let states = 0;

	const result = playGame(model, 12345, () => {
		states++;
	}, (currentModel, board, shapes) => {
		const input = observe(board, shapes);
		observations.push(input.join(","));

		for (let figure = 0; figure < shapes.length; figure++) {
			for (let y = 0; y < 8; y++) {
				for (let x = 0; x < 8; x++) {
					if (canPlace(board, shapes[figure], x, y)) return { figure, x, y };
				}
			}
		}
		return { figure: 0, x: -1, y: -1 };
	});

	assert(result.moves > 1, "game stopped before making multiple moves");
	assert(states === result.moves, "one state update is required per successful move");
	assert(observations.length === result.moves, "network policy was not called once per turn");
	assert(new Set(observations).size > 1, "network input did not change between turns");
	assert(result.reason === "game_over");
	assert(result.invalid_moves === 0);
});

test("initialized neural network can select a different remaining slot on a later turn", () => {
	const model = create(rng(1));
	const result = playGame(model, 12);
	assert(result.moves >= 2, "network repeated a consumed slot after its first move");
	assert(result.invalid_moves === 1 || result.reason === "game_over");
});

test("consumed slots have a distinct neural-network input marker", () => {
	const input = observe(empty(), [SHAPES[0], null, SHAPES[2]]);
	assert(input.slice(64, 89).some(value => value === 1));
	assert(input.slice(89, 114).every(value => value === -8));
	assert(input.slice(114, 139).some(value => value === 1));
});

test("invalid move ends the game and preserves score already earned", () => {
	let calls = 0;
	const result = playGame(create(), 8, () => {}, (model, board, shapes) => {
		calls++;
		if (calls > 1) return { figure: 0, x: -1, y: -1 };
		for (let figure = 0; figure < shapes.length; figure++) {
			for (let y = 0; y < 8; y++) {
				for (let x = 0; x < 8; x++) {
					if (canPlace(board, shapes[figure], x, y)) return { figure, x, y };
				}
			}
		}
		return { figure: 0, x: -1, y: -1 };
	});

	assert(result.reason === "invalid_move");
	assert(result.invalid_moves === 1);
	assert(result.moves === 1);
	assert(result.score > 0, "score from successful move was lost");
});

test("game stops only for real game over or an invalid move", () => {
	const result = playGame(create(), 91, () => {}, (model, board, shapes) => {
		for (let figure = 0; figure < shapes.length; figure++) {
			for (let y = 0; y < 8; y++) {
				for (let x = 0; x < 8; x++) {
					if (canPlace(board, shapes[figure], x, y)) return { figure, x, y };
				}
			}
		}
		return { figure: 0, x: -1, y: -1 };
	});
	assert(["game_over", "invalid_move"].includes(result.reason));
});

test("invalid move receives a large negative fitness penalty", () => {
	const fitness = calcFitness([
		{ score: 20, invalid_moves: 0, lines: 1 },
		{ score: 15, invalid_moves: 1, lines: 0 }
	], 10000);
	assert(fitness.fitness < -9000);
	assert(fitness.best_score === 20);
	assert(fitness.average_score === 17.5);
});

test("mutation changes weights and biases", () => {
	const model = create(() => 0.5);
	const changed = mutate(model, 0.1, () => 0);
	assert(changed.weights[0].length === 17792);
	assert(changed.weights[0][0] !== model.weights[0][0]);
	assert(changed.biases[0][0] !== model.biases[0][0]);
});

test("breed creates exactly ten models", () => {
	const model = create();
	const ranked = Array.from({ length: 10 }, (_, index) => ({
		model: create(),
		fitness: 10 - index
	}));
	const next = breed(ranked, { population: 10, elite: 10, mutation: 0.05 });
	assert(next.length === 10);
});

test("all ten models are evaluated sequentially before next generation", async () => {
	const models = Array.from({ length: 10 }, (_, id) => ({ id }));
	let active = 0;
	let maxActive = 0;
	const completed = [];
	const progress = [];

	const results = await evaluateSequential(models, async model => {
		active++;
		maxActive = Math.max(maxActive, active);
		await Promise.resolve();
		completed.push(model.id);
		active--;
		return { id: model.id, fitness: 10 - model.id };
	}, (done, total) => progress.push([done, total]));

	assert(results.length === 10);
	assert(completed.length === 10);
	equal(completed, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
	assert(maxActive === 1, "more than one model was evaluated simultaneously");
	equal(progress[progress.length - 1], [10, 10]);

	const ranked = results.sort((a, b) => b.fitness - a.fitness)
		.map(result => ({ model: create(), fitness: result.fitness }));
	assert(breed(ranked, { population: 10, elite: 10, mutation: 0.05 }).length === 10);
});

test("sequential evaluation stops after cancellation", async () => {
	let calls = 0;
	const results = await evaluateSequential([0, 1, 2, 3], async value => {
		calls++;
		return value === 1 ? { cancelled: true } : { value };
	});
	assert(calls === 2);
	assert(results.length === 1);
});

test("invalid model import is rejected", () => {
	let rejected = false;
	try {
		importData({});
	} catch {
		rejected = true;
	}
	assert(rejected);
});

let passed = 0;
const output = [];

for (const [name, run] of tests) {
	try {
		await run();
		passed++;
		output.push("PASS " + name);
	} catch (error) {
		output.push("FAIL " + name + " — " + error.message);
	}
}

document.querySelector("#summary").textContent = passed + "/" + tests.length + " passed";
document.querySelector("#out").textContent = output.join("\n");
