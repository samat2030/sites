import { create, breed, importData, empty, evaluateSequential } from "./core.js";

const $ = id => document.getElementById(id);
const DB = "bbea";
const POPULATION = 10;
const WORKERS = 1;

let S = {
	population: POPULATION,
	workers: WORKERS,
	mutation: 0.05,
	games: 4,
	elite: 10,
	seed: "",
	penalty: 10000
};
let models = [];
let history = [];
let gen = 0;
let running = false;
let worker = null;
let activeResolve = null;
let activeReject = null;
let lastCells = [];

function db() {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB, 1);
		request.onupgradeneeded = () => {
			["models", "generations", "settings"].forEach(store => {
				if (!request.result.objectStoreNames.contains(store)) {
					request.result.createObjectStore(store, { keyPath: "id" });
				}
			});
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function all(store) {
	const database = await db();
	return new Promise((resolve, reject) => {
		const request = database.transaction(store).objectStore(store).getAll();
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function put(store, value) {
	const database = await db();
	return new Promise((resolve, reject) => {
		const transaction = database.transaction(store, "readwrite");
		transaction.objectStore(store).put(value);
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
	});
}

function screen(id) {
	document.querySelectorAll(".screen").forEach(element => {
		element.classList.toggle("hidden", element.id !== id);
	});
}

function boardDraw(board, flash = false) {
	const host = $("board");
	if (!host.children.length) {
		host.innerHTML = Array.from({ length: 64 }, () => '<i class="cell"></i>').join("");
	}

	const cells = [...host.children];
	board.forEach((row, y) => row.forEach((value, x) => {
		const index = y * 8 + x;
		const cell = cells[index];
		cell.classList.toggle("filled", !!value);
		if (value && !lastCells[index]) {
			cell.classList.remove("filled");
			void cell.offsetWidth;
			cell.classList.add("filled");
		}
	}));

	lastCells = board.flat();
	if (flash) {
		const effect = $("clear-flash");
		effect.classList.remove("active");
		void effect.offsetWidth;
		effect.classList.add("active");
	}
}

function piecesDraw(shapes) {
	$("pieces").innerHTML = shapes.map(shape =>
		'<div class="piece-slot ' + (!shape ? "used" : "") + '">' +
		(shape
			? '<span class="piece-shape">' +
				Array.from({ length: 25 }, (_, index) =>
					'<i class="' + (shape.cells.some(([y, x]) => y * 5 + x === index) ? "" : "off") + '"></i>'
				).join("") +
			"</span>"
			: "") +
		"</div>"
	).join("");
}

function updateHardware() {
	const cores = Math.max(1, navigator.hardwareConcurrency || 2);
	const memory = navigator.deviceMemory || 2;
	const games = memory <= 2 ? 2 : 4;
	const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

	$("device-title").textContent = mobile ? "Мобильное устройство" : "Компьютер / ноутбук";
	$("device-subtitle").textContent = cores + " логических ядер · " +
		(navigator.deviceMemory ? memory + " ГБ RAM (оценка)" : "объём RAM скрыт браузером");
	$("recommendation").textContent =
		"Безопасный режим обучения: 10 моделей в поколении, строго по одной модели за раз. " +
		"Рекомендуем " + games + " партий на модель для этого устройства.";

	return { workers: WORKERS, population: POPULATION, games };
}

function syncRanges() {
	for (const id of ["workers", "population", "games", "mutation", "elite"]) {
		const input = $(id);
		const output = $(id + "-value");
		output.textContent = id === "mutation"
			? Number(input.value).toFixed(2)
			: id === "elite" ? input.value + "%" : input.value;
	}
}

function settingsToUI() {
	S.workers = WORKERS;
	S.population = POPULATION;
	for (const key of ["workers", "population", "games", "mutation", "elite"]) {
		$(key).value = S[key];
	}
	$("seed").value = S.seed || "";
	syncRanges();
}

function uiToSettings() {
	S.workers = WORKERS;
	S.population = POPULATION;
	S.games = Number($("games").value);
	S.mutation = Number($("mutation").value);
	S.elite = Number($("elite").value);
	S.seed = $("seed").value;
}

async function load() {
	await db();

	const savedSettings = (await all("settings")).find(item => item.id === "current");
	if (savedSettings) S = { ...S, ...savedSettings.value };

	S.workers = WORKERS;
	S.population = POPULATION;

	history = (await all("generations")).sort((a, b) => a.id - b.id);
	gen = history.length ? history[history.length - 1].id + 1 : 0;

	models = await all("models");
	if (models.length && !models[0].model) {
		const seeds = models
			.sort((a, b) => b.fitness - a.fitness)
			.slice(0, Math.max(2, Math.min(models.length, Math.ceil(POPULATION * 0.2))))
			.map(item => ({
				...item,
				model: {
					architecture: item.architecture,
					weights: item.weights.map(values => Float32Array.from(values)),
					biases: item.biases.map(values => Float32Array.from(values))
				}
			}));
		models = breed(seeds, S).map((model, id) => ({ id, model }));
	}
}

function updateState(message) {
	const state = message.state;
	boardDraw(state.board, state.cleared);
	piecesDraw(state.shapes);
	$("score").textContent = state.score;
	$("combo").textContent = "COMBO ×" + state.combo;
	$("combo-label").textContent = state.cleared ? "BLOCKS CLEARED!" : "ИИ СДЕЛАЛ ХОД";
	$("generation").textContent = gen;
	$("thinking").textContent = "ХОД " + state.turn;
	$("state").textContent =
		"Модель #" + message.id +
		" · партия " + message.game + " из " + S.games +
		" · ходов " + state.moves;
}

function getWorker() {
	if (worker) return worker;

	worker = new Worker("./worker.js", { type: "module" });
	worker.onmessage = event => {
		const message = event.data;

		if (message.type === "state") {
			if (running) updateState(message);
			return;
		}

		if (message.type === "done") {
			if (activeResolve) activeResolve(message);
			return;
		}

		if (message.type === "error") {
			if (activeReject) activeReject(new Error(message.message));
		}
	};

	worker.onerror = event => {
		if (activeReject) activeReject(new Error(event.message || "Ошибка Web Worker"));
	};

	return worker;
}

function runWorkerTask(task) {
	return new Promise((resolve, reject) => {
		const instance = getWorker();
		activeResolve = result => {
			activeResolve = null;
			activeReject = null;
			resolve(result);
		};
		activeReject = error => {
			activeResolve = null;
			activeReject = null;
			reject(error);
		};
		instance.postMessage(task);
	});
}

function stop() {
	running = false;

	if (worker) {
		worker.terminate();
		worker = null;
	}

	if (activeResolve) activeResolve({ cancelled: true });
	activeResolve = null;
	activeReject = null;
}

async function train() {
	if (running) return;

	running = true;
	$("state").textContent = "ИИ запускает обучение…";
	$("thinking").textContent = "ИИ АНАЛИЗИРУЕТ";
	$("progress").value = 0;

	if (!models.length) {
		models = Array.from({ length: POPULATION }, (_, id) => ({ id, model: create() }));
	} else {
		models = models.slice(0, POPULATION);
		if (models.length < POPULATION) {
			const seeds = models.length
				? models
				: [{ model: create(), fitness: 0 }];
			models = breed(seeds, S).map((model, id) => ({ id, model }));
		}
	}

	let failure = null;

	try {
		while (running) {
			const tasks = models.map((item, id) => ({
				id,
				model: item.model,
				generation: gen,
				settings: { ...S, workers: WORKERS, population: POPULATION }
			}));

			const results = await evaluateSequential(
				tasks,
				task => running ? runWorkerTask(task) : Promise.resolve({ cancelled: true }),
				(done, total) => {
					$("progress").value = done / total * 100;
					$("progress-text").textContent = "Поколение " + gen + " · " + done + "/" + total;
				}
			);

			if (!running) break;

			const ranked = results.map((result, index) => ({
				...models[index],
				...result.metrics,
				model: tasks[index].model
			})).sort((a, b) => b.fitness - a.fitness);

			const record = {
				id: gen,
				best_fitness: ranked[0].fitness,
				average_fitness: ranked.reduce((sum, item) => sum + item.fitness, 0) / ranked.length,
				average_score: ranked.reduce((sum, item) => sum + item.average_score, 0) / ranked.length,
				max_score: Math.max(...ranked.map(item => item.best_score)),
				games: ranked.length * S.games,
				invalid: ranked.reduce((sum, item) => sum + item.invalid_moves, 0),
				lines: ranked.reduce((sum, item) => sum + item.lines, 0)
			};

			history.push(record);
			await put("generations", record);

			for (const item of ranked) {
				await put("models", {
					id: gen * 10000 + item.id,
					generation: gen,
					fitness: item.fitness,
					best_score: item.best_score,
					average_score: item.average_score,
					architecture: item.model.architecture,
					weights: item.model.weights.map(values => Array.from(values)),
					biases: item.model.biases.map(values => Array.from(values))
				});
			}

			models = breed(ranked, S).map((model, id) => ({ id, model }));
			gen++;
			await put("settings", { id: "current", value: S });

			$("best").textContent = Math.max(0, ...ranked.map(item => item.best_score));
			$("generation").textContent = gen;
			$("progress-text").textContent = "Поколение " + (gen - 1) + " завершено";
			$("state").textContent = "Все 10 моделей оценены. Подготовлено следующее поколение.";
		}
	} catch (error) {
		failure = error;
		$("state").textContent = "Ошибка обучения: " + error.message;
		console.error(error);
	} finally {
		stop();
		$("thinking").textContent = "ОЖИДАНИЕ";
		if (!failure && $("game") && !$("game").classList.contains("hidden")) {
			$("state").textContent = "Обучение остановлено.";
		}
	}
}

function interrupt() {
	if (!running) {
		screen("home");
		return;
	}
	stop();
	$("confirm-overlay").classList.add("hidden");
	screen("home");
}

async function init() {
	await load();
	const recommended = updateHardware();
	settingsToUI();

	document.querySelectorAll("[data-back]").forEach(button => {
		button.onclick = () => screen(button.dataset.back);
	});

	$("start").onclick = () => {
		screen("game");
		$("score").textContent = "0";
		$("best").textContent = history.length
			? Math.max(...history.map(item => item.max_score))
			: "0";
		$("generation").textContent = gen;
		$("board").innerHTML = "";
		lastCells = [];
		boardDraw(empty());
		piecesDraw([null, null, null]);
		train();
	};

	$("open-settings").onclick = () => screen("settings");
	$("back-game").onclick = $("interrupt").onclick = () => {
		$("confirm-overlay").classList.remove("hidden");
	};
	$("continue-game").onclick = () => $("confirm-overlay").classList.add("hidden");
	$("confirm-stop").onclick = interrupt;

	for (const id of ["workers", "population", "games", "mutation", "elite"]) {
		$(id).addEventListener("input", syncRanges);
	}

	$("apply-recommended").onclick = () => {
		S = { ...S, ...recommended };
		settingsToUI();
	};

	$("save-settings").onclick = async () => {
		uiToSettings();
		await put("settings", { id: "current", value: S });
		$("save-settings").textContent = "Сохранено ✓";
		setTimeout(() => {
			$("save-settings").textContent = "Сохранить настройки";
		}, 1400);
		screen("home");
	};
}

init().catch(error => {
	console.error(error);
	$("device-title").textContent = "Не удалось загрузить настройки";
	$("device-subtitle").textContent = error.message;
});
