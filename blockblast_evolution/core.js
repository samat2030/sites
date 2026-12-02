export const SHAPES = [
	{ id: "domino_h", rate: 1, cells: [[0, 0], [0, 1]] },
	{ id: "square_2", rate: 1, cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
	{ id: "single", rate: 1, cells: [[0, 0]] },
	{ id: "trio_h", rate: 1, cells: [[0, 0], [0, 1], [0, 2]] },
	{ id: "corner_3", rate: 1, cells: [[0, 0], [0, 1], [0, 2], [1, 0]] },
	{ id: "tall_t_4", rate: 1, cells: [[0, 0], [1, 0], [1, 1], [2, 0]] },
	{ id: "long_corner_5", rate: 1, cells: [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0]] },
	{ id: "square_3", rate: 1, cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]] },
	{ id: "line_4", rate: 1, cells: [[0, 0], [0, 1], [0, 2], [0, 3]] },
	{ id: "line_5", rate: 1, cells: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]] },
	{ id: "domino_v", rate: 1, cells: [[0, 0], [1, 0]] },
	{ id: "trio_v", rate: 1, cells: [[0, 0], [1, 0], [2, 0]] }
];

export const empty = () => Array.from({ length: 8 }, () => Array(8).fill(0));

export function rotateShape(shape, degrees = 0) {
	if (!shape || ![0, 90, 180, 270].includes(degrees)) {
		throw new Error("Недопустимый поворот фигуры");
	}

	let cells = shape.cells.map(([y, x]) => [y, x]);
	for (let turn = 0; turn < degrees / 90; turn++) {
		const height = Math.max(...cells.map(([y]) => y)) + 1;
		cells = cells.map(([y, x]) => [x, height - 1 - y]);
	}

	const minY = Math.min(...cells.map(([y]) => y));
	const minX = Math.min(...cells.map(([, x]) => x));
	cells = cells
		.map(([y, x]) => [y - minY, x - minX])
		.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

	return { ...shape, rotation: degrees, cells };
}

export function getRotations(shape) {
	if (shape.id === "square_2" || shape.id === "square_3") {
		return [rotateShape(shape, 0)];
	}

	return [0, 90, 180, 270].map(degrees => rotateShape(shape, degrees));
}

export const SHAPE_VARIANTS = SHAPES.flatMap(shape =>
	getRotations(shape).map(variant => ({
		...variant,
		sourceId: shape.id,
		variantId: shape.id + "_" + variant.rotation
	}))
);

export function canPlace(board, shape, x, y) {
	return !!shape &&
		Number.isInteger(x) &&
		Number.isInteger(y) &&
		shape.cells.every(([dy, dx]) =>
			y + dy >= 0 &&
			y + dy < 8 &&
			x + dx >= 0 &&
			x + dx < 8 &&
			!board[y + dy][x + dx]
		);
}

export const canPlaceExact = canPlace;

export function resolvePlacement(board, shape, x, y) {
	if (!canPlace(board, shape, x, y)) return null;

	const next = board.map(row => row.slice());
	for (const [dy, dx] of shape.cells) next[y + dy][x + dx] = 1;

	return {
		board: next,
		shape,
		rotation: shape.rotation ?? 0
	};
}

export function place(board, shape, x, y) {
	return resolvePlacement(board, shape, x, y)?.board ?? null;
}

export function clear(board) {
	const rows = [];
	const cols = [];

	for (let y = 0; y < 8; y++) {
		if (board[y].every(Boolean)) rows.push(y);
	}
	for (let x = 0; x < 8; x++) {
		if (board.every(row => row[x])) cols.push(x);
	}

	const next = board.map(row => row.slice());
	for (const y of rows) for (let x = 0; x < 8; x++) next[y][x] = 0;
	for (const x of cols) for (let y = 0; y < 8; y++) next[y][x] = 0;

	return {
		board: next,
		rows,
		cols,
		full: next.every(row => row.every(value => !value))
	};
}

export const hasMove = (board, shape) => {
	if (!shape) return false;
	for (let y = 0; y < 8; y++) {
		for (let x = 0; x < 8; x++) {
			if (canPlace(board, shape, x, y)) return true;
		}
	}
	return false;
};

export const gameOver = (board, shapes) => !shapes.some(shape => hasMove(board, shape));

export function observe(board, shapes) {
	return [
		...board.flat(),
		...shapes.flatMap(shape => shape
			? Array.from({ length: 25 }, (_, index) =>
				shape.cells.some(([y, x]) => y * 5 + x === index) ? 1 : 0
			)
			: Array(25).fill(-8)
		)
	];
}

export function rng(seed) {
	let state = seed >>> 0 || 1;
	return () => {
		state += 0x6D2B79F5;
		let value = state;
		value = Math.imul(value ^ value >>> 15, value | 1);
		value ^= value + Math.imul(value ^ value >>> 7, value | 61);
		return ((value ^ value >>> 14) >>> 0) / 4294967296;
	};
}

export function deal(board, random) {
	const free = board.flat().filter(value => !value).length;
	const fill = 1 - free / 64;
	const weights = SHAPE_VARIANTS.map(variant => {
		const source = SHAPES.find(shape => shape.id === variant.sourceId);
		const rotationCount = getRotations(source).length;
		const sizeFactor = free > 48
			? (source.cells.length >= 3 ? 1.8 : 0.4)
			: free > 28
				? 1
				: source.cells.length <= 3 ? 1.3 : 0.8;
		return source.rate * sizeFactor *
			Math.max(0.15, 1 - fill * 0.45) / rotationCount;
	});

	const total = weights.reduce((sum, weight) => sum + weight, 0);
	return Array.from({ length: 3 }, () => {
		let pick = random() * total;
		for (let index = 0; index < SHAPE_VARIANTS.length; index++) {
			pick -= weights[index];
			if (pick <= 0) return SHAPE_VARIANTS[index];
		}
		return SHAPE_VARIANTS[SHAPE_VARIANTS.length - 1];
	});
}

export const ARCH = [139, 128, 64, 3];

export function create(random = Math.random) {
	const weights = [];
	const biases = [];

	for (let layer = 0; layer < 3; layer++) {
		const count = ARCH[layer] * ARCH[layer + 1];
		const scale = Math.sqrt(2 / ARCH[layer]);
		weights.push(Float32Array.from({ length: count }, () => (random() * 2 - 1) * scale));
		biases.push(new Float32Array(ARCH[layer + 1]));
	}

	return { architecture: [...ARCH], weights, biases };
}

export function forward(model, input) {
	let activations = input;

	for (let layer = 0; layer < 3; layer++) {
		const output = new Float32Array(ARCH[layer + 1]);
		const weights = model.weights[layer];
		const biases = model.biases[layer];

		for (let neuron = 0; neuron < output.length; neuron++) {
			let sum = biases[neuron];
			for (let index = 0; index < activations.length; index++) {
				sum += activations[index] * weights[index * output.length + neuron];
			}
			output[neuron] = layer === 2
				? 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, sum))))
				: Math.max(0, sum);
		}
		activations = output;
	}

	return activations;
}

export const decode = output => ({
	x: Math.floor(output[0] * 8),
	y: Math.floor(output[1] * 8),
	figure: Math.min(2, Math.floor(output[2] * 3))
});

export const choose = (model, board, shapes) => decode(forward(model, observe(board, shapes)));

export function playGame(model, seed, onState = () => {}, selectMove = choose, dealFigures = deal) {
	const random = rng(seed);
	let board = empty();
	let shapes = dealFigures(board, random);
	let score = 0;
	let combo = 0;
	let lines = 0;
	let moves = 0;
	let invalidMoves = 0;
	let turn = 0;

	while (true) {
		if (shapes.every(shape => !shape)) shapes = dealFigures(board, random);

		if (shapes.every(shape => !shape) || gameOver(board, shapes)) {
			return { score, lines, moves, invalid_moves: invalidMoves, reason: "game_over" };
		}

		const move = selectMove(model, board, shapes);
		const shape = shapes[move?.figure];
		const placement = resolvePlacement(board, shape, move?.x, move?.y);

		if (!placement) {
			invalidMoves++;
			return { score, lines, moves, invalid_moves: invalidMoves, reason: "invalid_move" };
		}

		board = placement.board;
		const placedShape = placement.shape;
		const cleared = clear(board);
		const clearedCount = cleared.rows.length + cleared.cols.length;
		board = cleared.board;
		combo = clearedCount ? combo + 1 : 0;
		score += placedShape.cells.length +
			clearedCount * 10 +
			(clearedCount ? Math.max(0, combo - 1) * 5 : 0) +
			(cleared.full ? 20 : 0);
		lines += clearedCount;
		moves++;
		turn++;

		shapes[move.figure] = null;
		if (shapes.every(shape => !shape)) shapes = dealFigures(board, random);

		onState({
			board: board.map(row => row.slice()),
			shapes: [...shapes],
			score,
			combo,
			turn,
			cleared: clearedCount > 0,
			lines,
			moves,
			placed: {
				id: placedShape.id,
				rotation: placement.rotation,
				cells: placedShape.cells.map(cell => [...cell])
			}
		});
	}
}

export function mutate(model, strength, random = Math.random) {
	return {
		architecture: [...model.architecture],
		weights: model.weights.map(values => Float32Array.from(values, value =>
			value + (random() < 0.05 ? (random() * 2 - 1) * strength * 2.5 : 0)
		)),
		biases: model.biases.map(values => Float32Array.from(values, value =>
			value + (random() < 0.05 ? (random() * 2 - 1) * strength * 2.5 : 0)
		))
	};
}

export function breed(ranked, settings, random = Math.random) {
	const count = settings.population;
	const eliteCount = Math.max(1, Math.floor(count * settings.elite / 100));
	const next = ranked.slice(0, eliteCount).map(item => item.model);
	const parentPool = Math.max(1, Math.ceil(ranked.length * 0.1));
	const parent = () => ranked[Math.floor(random() * parentPool)].model;

	while (next.length < eliteCount + Math.floor(count * 0.8)) {
		next.push(mutate(parent(), settings.mutation, random));
	}
	while (next.length < count) next.push(create(random));
	return next.slice(0, count);
}

export function calcFitness(results, penalty) {
	const scores = results.map(result => result.score);
	const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
	const best = Math.max(...scores);
	const invalid = results.reduce((sum, result) => sum + result.invalid_moves, 0);
	const moves = results.reduce((sum, result) => sum + (result.moves || 0), 0);
	const lines = results.reduce((sum, result) => sum + (result.lines || 0), 0);

	return {
		average_score: average,
		best_score: best,
		fitness: 0.7 * average + 0.3 * best + moves * 25 + lines * 5 - invalid * penalty,
		invalid_moves: invalid,
		moves,
		lines
	};
}

export async function evaluateSequential(items, evaluate, onProgress = () => {}) {
	const results = [];
	for (let index = 0; index < items.length; index++) {
		const result = await evaluate(items[index], index);
		if (result?.cancelled) break;
		results.push(result);
		onProgress(index + 1, items.length);
	}
	return results;
}

export function exportData(model, meta = {}) {
	return {
		format: "BBEA",
		version: 1,
		model: {
			architecture: model.architecture,
			activation: "relu_sigmoid",
			weights: model.weights.map(values => Array.from(values)),
			biases: model.biases.map(values => Array.from(values))
		},
		...meta
	};
}

export function importData(data) {
	if (data?.format !== "BBEA" || data.version !== 1 ||
		JSON.stringify(data.model?.architecture) !== "[139,128,64,3]") {
		throw Error("Несовместимая модель");
	}

	const sizes = [[17792, 128], [8192, 64], [192, 3]];
	const { weights, biases } = data.model;
	if (weights?.length !== 3 || biases?.length !== 3) throw Error("Нет матриц");

	for (let index = 0; index < 3; index++) {
		if (weights[index].length !== sizes[index][0] ||
			biases[index].length !== sizes[index][1] ||
			[...weights[index], ...biases[index]].some(value => !Number.isFinite(value))) {
			throw Error("Некорректные веса");
		}
	}

	return {
		architecture: data.model.architecture,
		weights: weights.map(values => Float32Array.from(values)),
		biases: biases.map(values => Float32Array.from(values)),
		generation: data.generation || 0,
		fitness: data.fitness || 0,
		best_score: data.best_score || 0
	};
}
