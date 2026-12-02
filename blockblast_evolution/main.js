import { create, breed, importData, empty, evaluateSequential } from "./core.js";

const $ = id => document.getElementById(id);
const DB = "bbea";
const WORKERS = 1;

let S = {
	population: 8,
	workers: WORKERS,
	mutation: 0.05,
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
let stats = { games: 0, moves: 0, bestScore: 0, currentScore: 0, currentMoves: 0, currentCombo: 0 };
let bestModel = null;
let exportUrl = null;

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

async function clearStore(store) {
	const database = await db();
	return new Promise((resolve, reject) => {
		const transaction = database.transaction(store, "readwrite");
		transaction.objectStore(store).clear();
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
	});
}

function serializeModel(model) {
	return {
		architecture: [...model.architecture],
		weights: model.weights.map(values => Array.from(values)),
		biases: model.biases.map(values => Array.from(values))
	};
}

function prepareExportLink(model, meta = {}) {
	const link = $("export-model");
	if (exportUrl) URL.revokeObjectURL(exportUrl);
	exportUrl = null;
	if (!model) {
		link.removeAttribute("href");
		link.setAttribute("aria-disabled", "true");
		return;
	}
	const payload = {
		format: "BBEA",
		version: 1,
		generation: meta.generation || 0,
		fitness: meta.fitness || 0,
		best_score: meta.best_score || 0,
		model: serializeModel(model)
	};
	exportUrl = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: "application/json" }));
	link.href = exportUrl;
	link.download = "bbea-model.json";
	link.removeAttribute("aria-disabled");
}

function saveStats() {
	try {
		localStorage.setItem("bbea-counters", JSON.stringify(stats));
	} catch (error) {
		console.warn("Не удалось сохранить счётчики", error);
	}
}

async function resetCounters(clearHistory = false) {
	stats = { games: 0, moves: 0, bestScore: 0, currentScore: 0, currentMoves: 0, currentCombo: 0 };
	gen = 0;
	if (clearHistory) {
		await clearStore("generations");
		history = [];
	}
	saveStats();
	$("score").textContent = "0";
	$("best").textContent = "0";
	$("generation").textContent = "0";
	$("combo").textContent = "COMBO ×0";
	$("thinking").textContent = "ОЖИДАНИЕ";
	$("progress").value = 0;
	$("progress-text").textContent = "Подготовка…";
}

async function importModel(file) {
	if (running) throw new Error("Сначала останови обучение.");
	const data = JSON.parse(await file.text());
	const model = importData(data);
	await clearStore("models");
	await resetCounters(true);
	await put("models", {
		id: 0,
		generation: data.generation || 0,
		fitness: data.fitness || 0,
		best_score: data.best_score || 0,
		architecture: model.architecture,
		weights: model.weights.map(values => Array.from(values)),
		biases: model.biases.map(values => Array.from(values))
	});
	models = [{ id: 0, model }];
	bestModel = { model, generation: 0, fitness: data.fitness || 0, best_score: data.best_score || 0 };
	prepareExportLink(model, bestModel);
	$("state").textContent = "Модель импортирована. Она станет родителем нового поколения.";
	alert("Модель успешно импортирована.");
}

async function resetModels() {
	if (running) {
		alert("Сначала останови обучение.");
		return;
	}
	if (!confirm("Сбросить веса, историю поколений и все счётчики? Обучение начнётся с нуля.")) return;
	await clearStore("models");
	await resetCounters(true);
	models = [];
	bestModel = null;
	prepareExportLink(null);
	$("state").textContent = "Веса сброшены. Новые модели будут созданы при запуске.";
	alert("Веса моделей сброшены.");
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
	const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
	$("device-title").textContent = mobile ? "Мобильное устройство" : "Компьютер / ноутбук";
	$("device-subtitle").textContent = cores + " логических ядер · " +
		(navigator.deviceMemory ? memory + " ГБ RAM (оценка)" : "объём RAM скрыт браузером");
	$("recommendation").textContent =
		"Модели оцениваются строго по одной за раз. Большая популяция повышает нагрузку и время обучения.";
	return { workers: WORKERS };
}

function syncRanges() {
	for (const id of ["workers", "population", "mutation", "elite"]) {
		const input = $(id);
		const output = $(id + "-value");
		output.textContent = id === "mutation"
			? Number(input.value).toFixed(2)
			: id === "elite" ? input.value + "%" : input.value;
	}
}

function settingsToUI() {
	S.workers = WORKERS;
	for (const key of ["workers", "mutation", "elite"]) $(key).value = S[key];
	$("population").value = S.population;
	$("population-value").textContent = S.population;
	$("seed").value = S.seed || "";
	syncRanges();
}

function uiToSettings() {
	S.workers = WORKERS;
	S.population = Number($("population").value);
	S.mutation = Number($("mutation").value);
	S.elite = Number($("elite").value);
	S.seed = $("seed").value;
}

async function load() {
	await db();

	const savedSettings = (await all("settings")).find(item => item.id === "current");
	if (savedSettings) S = { ...S, ...savedSettings.value };

	S.workers = WORKERS;
	S.population = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096].includes(Number(S.population)) ? Number(S.population) : 8;

	try {
		const savedStats = JSON.parse(localStorage.getItem("bbea-counters") || "null");
		if (savedStats && typeof savedStats === "object") stats = { ...stats, ...savedStats };
	} catch {}

	history = (await all("generations")).sort((a, b) => a.id - b.id);
	gen = history.length ? history[history.length - 1].id + 1 : 0;
	stats.bestScore = Math.max(stats.bestScore || 0, ...history.map(item => item.max_score || 0));
	stats.games = Math.max(stats.games || 0, history.reduce((sum, item) => sum + (item.games || 0), 0));
	stats.moves = Math.max(stats.moves || 0, history.reduce((sum, item) => sum + (item.moves || 0), 0));
	saveStats();

	models = await all("models");
	const savedBest = [...models].sort((a, b) => (b.fitness || 0) - (a.fitness || 0))[0];
	if (savedBest) {
		bestModel = {
			model: { architecture: savedBest.architecture, weights: savedBest.weights.map(values => Float32Array.from(values)), biases: savedBest.biases.map(values => Float32Array.from(values)) },
			generation: savedBest.generation || 0,
			fitness: savedBest.fitness || 0,
			best_score: savedBest.best_score || 0
		};
		prepareExportLink(bestModel.model, bestModel);
	}
	if (models.length && !models[0].model) {
		const seeds = models
			.sort((a, b) => b.fitness - a.fitness)
			.slice(0, Math.max(2, Math.min(models.length, Math.ceil(S.population * 0.2))))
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
	stats.currentScore = state.score;
	stats.currentMoves = state.moves;
	stats.currentCombo = state.combo;
	saveStats();
	boardDraw(state.board, state.cleared);
	piecesDraw(state.shapes);
	$("score").textContent = state.score;
	$("combo").textContent = "COMBO ×" + state.combo;
	$("combo-label").textContent = state.cleared ? "BLOCKS CLEARED!" : "ИИ СДЕЛАЛ ХОД";
	$("generation").textContent = gen;
	$("thinking").textContent = "ХОД " + state.turn;
	$("state").textContent =
		"Модель #" + message.id +
		" · ходов " + state.moves;
}

function getWorker() {
	if (worker) return worker;

	worker = new Worker("./worker.js", { type: "module" });
	worker.onmessage = event => {
		const message = event.data;

		if (message.type === "start") {
			stats.currentScore = 0;
			stats.currentMoves = 0;
			stats.currentCombo = 0;
			saveStats();
			$("score").textContent = "0";
			$("combo").textContent = "COMBO ×0";
			$("thinking").textContent = "МОДЕЛЬ #" + message.id;
			$("state").textContent = "Модель #" + message.id + " начала новую партию.";
			return;
		}

		if (message.type === "state") {
			if (running) updateState(message);
			return;
		}

		if (message.type === "done") {
			const result = message.results?.[0];
			if (result) {
				stats.games++;
				stats.moves += result.moves || 0;
				stats.bestScore = Math.max(stats.bestScore, result.score || 0);
				saveStats();
				$("best").textContent = stats.bestScore;
			}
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
		models = Array.from({ length: S.population }, (_, id) => ({ id, model: create() }));
	} else {
		models = models.slice(0, S.population);
		if (models.length < S.population) {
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
				settings: { ...S, workers: WORKERS, population: S.population }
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
				
				invalid: ranked.reduce((sum, item) => sum + item.invalid_moves, 0),
				lines: ranked.reduce((sum, item) => sum + item.lines, 0),
				games: ranked.length,
				moves: ranked.reduce((sum, item) => sum + (item.moves || 0), 0)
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

			const generationBest = ranked[0];
			if (!bestModel || generationBest.fitness > bestModel.fitness) {
				bestModel = { model: generationBest.model, generation: gen, fitness: generationBest.fitness, best_score: generationBest.best_score };
				prepareExportLink(bestModel.model, bestModel);
			}

			models = breed(ranked, S).map((model, id) => ({ id, model }));
			gen++;
			stats.bestScore = Math.max(stats.bestScore, record.max_score);
			saveStats();
			await put("settings", { id: "current", value: S });

			$("best").textContent = stats.bestScore;
			$("generation").textContent = gen;
			$("progress-text").textContent = "Поколение " + (gen - 1) + " завершено";
			$("state").textContent = "Все " + ranked.length + " моделей оценены. Подготовлено следующее поколение.";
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
		$("best").textContent = stats.bestScore;
		stats.currentScore = 0;
		stats.currentMoves = 0;
		stats.currentCombo = 0;
		saveStats();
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

	for (const id of ["workers", "population", "mutation", "elite"]) {
		$(id).addEventListener("input", syncRanges);
	}

	$("export-model").onclick = event => {
		if (!$("export-model").href || $("export-model").getAttribute("aria-disabled") === "true") {
			event.preventDefault();
			alert("Пока нет модели для экспорта. Сначала запусти обучение или импортируй модель.");
		}
	};
	$("import-model").onclick = () => $("model-file").click();
	$("model-file").onchange = async event => {
		const file = event.target.files?.[0];
		if (!file) return;
		try {
			await importModel(file);
		} catch (error) {
			alert("Не удалось импортировать модель: " + error.message);
		}
		event.target.value = "";
	};
	$("reset-model").onclick = () => resetModels().catch(error => alert("Ошибка сброса: " + error.message));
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

let pageLoaded = document.readyState === "complete";
let appReady = false;

function enableStart() {
	if (pageLoaded && appReady) $("start").disabled = false;
}

window.addEventListener("load", () => {
	pageLoaded = true;
	enableStart();
}, { once: true });

init().then(() => {
	appReady = true;
	enableStart();
}).catch(error => {
	console.error(error);
	$("device-title").textContent = "Не удалось загрузить настройки";
	$("device-subtitle").textContent = error.message;
	$("state").textContent = "Ошибка загрузки: " + error.message;
});


if ("serviceWorker" in navigator) {
	navigator.serviceWorker.register("./sw.js").catch(error => console.warn("Офлайн-кеш недоступен:", error));
}
