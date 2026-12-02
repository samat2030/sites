import {
	empty,
	canPlace,
	place,
	clear,
	gameOver,
	SHAPES,
	SHAPE_VARIANTS,
	rotateShape,
	getRotations,
	resolvePlacement,
	canPlaceExact,
	rng,
	deal,
	create,
	forward,
	decode,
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

test("the preset remains exactly twelve unchanged source figures", () => {
	assert(SHAPES.length === 12);
	SHAPES.forEach((shape, index) => equal(shape.cells, expectedShapes[index]));
});

test("rotation variants are generated before reaching the three slots", () => {
	assert(SHAPE_VARIANTS.length === 42);
	assert(SHAPE_VARIANTS.every(variant => SHAPES.some(shape => shape.id === variant.sourceId)));
	for (const shape of SHAPES) {
		const rotations = getRotations(shape);
		if (shape.id === "square_2" || shape.id === "square_3") {
			assert(rotations.length === 1, "square figure must not create rotation variants");
		} else {
			assert(rotations.length === 4, "non-square figure must have four rotation states");
			equal(rotations.map(variant => variant.rotation), [0, 90, 180, 270]);
		}
	}
});

test("all four rotation states preserve occupied-cell counts and do not mirror", () => {
	for (const shape of SHAPES) {
		for (const variant of getRotations(shape)) {
			assert(variant.cells.length === shape.cells.length);
			assert(variant.cells.every(([y, x]) => y >= 0 && x >= 0 && y < 5 && x < 5));
		}
	}
	const asymmetric = SHAPES[4];
	const mirrored = asymmetric.cells.map(([y, x]) => [y, 2 - x])
		.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	assert(!getRotations(asymmetric).some(variant =>
		JSON.stringify(variant.cells) === JSON.stringify(mirrored)
	), "mirror orientation was generated");
});

test("rotation does not mutate the twelve source presets", () => {
	for (let index = 0; index < SHAPES.length; index++) {
		const original = JSON.stringify(SHAPES[index].cells);
		for (const degrees of [0, 90, 180, 270]) rotateShape(SHAPES[index], degrees);
		assert(JSON.stringify(SHAPES[index].cells) === original);
	}
});

test("visual and neural-input masks use the same rotated slot coordinates", () => {
	for (const shape of SHAPE_VARIANTS) {
		const mask = Array.from({ length: 25 }, (_, index) =>
			shape.cells.some(([y, x]) => y * 5 + x === index) ? 1 : 0
		);
		const input = observe(empty(), [shape, null, null]).slice(64, 89);
		equal(input, mask, "network mask differs from visual coordinates for " + shape.id);
	}
});

test("deal returns only pre-rotated variants from the fixed preset", () => {
	for (let seed = 1; seed <= 200; seed++) {
		for (const shape of deal(empty(), rng(seed))) {
			assert(shape === null || SHAPE_VARIANTS.includes(shape));
		}
	}
});

test("seeded generator can produce every pre-rotated variant", () => {
	const seen = new Set();
	for (let seed = 1; seed <= 1000; seed++) {
		const batch = deal(empty(), rng(seed));
		assert(batch.length === 3 && batch.every(Boolean));
		batch.forEach(shape => seen.add(shape.variantId));
	}
	assert(seen.size === SHAPE_VARIANTS.length,
		"not all pre-rotated variants appeared: " + seen.size + "/" + SHAPE_VARIANTS.length);
});

test("game over checks the exact slot orientation and every available slot", () => {
	const board = Array.from({ length: 8 }, () => Array(8).fill(1));
	for (let y = 0; y < 5; y++) board[y][0] = 0;
	const horizontalFive = getRotations(SHAPES[9]).find(shape => shape.rotation === 0);
	const verticalFive = getRotations(SHAPES[9]).find(shape => shape.rotation === 90);
	assert(gameOver(board, [horizontalFive, null, null]),
		"game over must not rotate a slot figure on the 8x8 board");
	assert(!gameOver(board, [horizontalFive, null, verticalFive]),
		"a different available slot can still be placed");
});

test("placement validates the selected orientation without trying rotations", () => {
	const board = empty();
	const horizontalFive = getRotations(SHAPES[9]).find(shape => shape.rotation === 0);
	const verticalFive = getRotations(SHAPES[9]).find(shape => shape.rotation === 90);
	assert(canPlace(board, horizontalFive, 3, 0));
	assert(!canPlace(board, horizontalFive, 4, 0));
	assert(canPlace(board, verticalFive, 0, 3));
	assert(!canPlaceExact(board, horizontalFive, 4, 0));
	board[0][0] = 1;
	assert(!canPlace(board, horizontalFive, 0, 0));
});

test("placement installs the exact mask already present in the slot", () => {
	const board = empty();
	const rotated = getRotations(SHAPES[4]).find(shape => shape.rotation === 90);
	const result = resolvePlacement(board, rotated, 0, 0);
	assert(result);
	assert(result.rotation === 90);
	equal(result.shape.cells, rotated.cells);
	const expected = board.map(row => row.slice());
	for (const [y, x] of rotated.cells) expected[y][x] = 1;
	equal(result.board, expected);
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

test("game continues beyond 512 moves and has no fixed move-count ending", () => {
	const single = SHAPE_VARIANTS.find(shape => shape.sourceId === "single");
	let calls = 0;
	const result = playGame(
		create(),
		123,
		() => {},
		(model, board, shapes) => {
			calls++;
			if (calls > 520) return { figure: 0, x: -1, y: -1 };
			const figure = shapes.findIndex(Boolean);
			const x = board[0].findIndex(value => !value);
			return { figure, x, y: 0 };
		},
		() => [single, single, single]
	);
	assert(result.moves === 520);
	assert(result.reason === "invalid_move");
	assert(result.invalid_moves === 1);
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

test("neural network receives rotated slot masks but has no rotation output", () => {
	const rotated = getRotations(SHAPES[4]).find(shape => shape.rotation === 90);
	const input = observe(empty(), [rotated, SHAPE_VARIANTS[0], null]);
	assert(input.length === 139);
	const output = decode(forward(create(rng(1)), input));
	equal(Object.keys(output).sort(), ["figure", "x", "y"]);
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

test("fitness explicitly rewards surviving for more moves", () => {
	const short = calcFitness([{ score: 10, moves: 1, lines: 0, invalid_moves: 1 }], 10000);
	const long = calcFitness([{ score: 10, moves: 3, lines: 0, invalid_moves: 1 }], 10000);
	assert(long.fitness > short.fitness);
	assert(long.moves === 3);
});

test("mutation changes weights and biases", () => {
	const model = create(() => 0.5);
	const changed = mutate(model, 0.1, () => 0);
	assert(changed.weights[0].length === 17792);
	assert(changed.weights[0][0] !== model.weights[0][0]);
	assert(changed.biases[0][0] !== model.biases[0][0]);
});

test("breed respects power-of-two population sizes", () => {
	const ranked = Array.from({ length: 8 }, (_, index) => ({
		model: create(),
		fitness: 8 - index
	}));
	for (const population of [1, 2, 4, 8, 16, 32, 64]) {
		const next = breed(ranked, { population, elite: 10, mutation: 0.05 });
		assert(next.length === population, "incorrect population size: " + population);
	}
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
