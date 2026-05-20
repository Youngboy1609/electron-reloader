'use strict';
const assert = require('assert');
const EventEmitter = require('events');
const Module = require('module');
const path = require('path');

const hasOwnProperty = (object, property) => Object.prototype.hasOwnProperty.call(object, property);

function createElectron({isPackaged}) {
	const app = new EventEmitter();
	app.isPackaged = isPackaged;
	app.exitCalls = [];
	app.relaunchCalls = 0;
	app.releaseSingleInstanceLockCalls = 0;
	app.exit = exitCode => {
		app.exitCalls.push(exitCode);
	};

	app.relaunch = () => {
		app.relaunchCalls++;
	};

	app.releaseSingleInstanceLock = () => {
		app.releaseSingleInstanceLockCalls++;
	};

	return {
		app,
		BrowserWindow: {
			getAllWindows: () => []
		}
	};
}

function loadReloader({electron, spawnCalls}) {
	const watcher = new EventEmitter();
	watcher.close = () => {};
	const originalLoad = Module._load;

	delete require.cache[require.resolve('../index.js')];

	Module._load = (request, parent, isMain) => {
		if (request === 'child_process') {
			return {
				spawn: (...arguments_) => {
					spawnCalls.push(arguments_);
				}
			};
		}

		if (request === 'electron') {
			return electron;
		}

		if (request === 'chokidar') {
			return {
				watch: () => watcher
			};
		}

		if (request === 'electron-is-dev') {
			return true;
		}

		if (request === 'date-time') {
			return () => '2021-01-01 00:00:00';
		}

		if (request === 'chalk') {
			return {
				bold: value => value,
				dim: value => value
			};
		}

		if (request === 'find-up') {
			return {
				sync: (name, {cwd}) => path.join(cwd, name)
			};
		}

		return originalLoad(request, parent, isMain);
	};

	try {
		return {
			reloader: require('../index.js'),
			watcher
		};
	} finally {
		Module._load = originalLoad;
	}
}

function withProcessState({defaultApp}, run) {
	const originalArgv = process.argv;
	const hadDefaultApp = hasOwnProperty(process, 'defaultApp');
	const originalDefaultApp = process.defaultApp;

	process.argv = [process.execPath, '/fixture/main.js', '--flag'];
	process.defaultApp = defaultApp;

	try {
		run();
	} finally {
		process.argv = originalArgv;

		if (hadDefaultApp) {
			process.defaultApp = originalDefaultApp;
		} else {
			delete process.defaultApp;
		}
	}
}

function createModuleObject() {
	return {
		filename: '/fixture/main.js',
		children: []
	};
}

withProcessState({defaultApp: true}, () => {
	const spawnCalls = [];
	const electron = createElectron({isPackaged: false});
	const {reloader, watcher} = loadReloader({electron, spawnCalls});

	reloader(createModuleObject());
	watcher.emit('change', 'main.js');
	watcher.emit('change', 'main.js');

	assert.deepStrictEqual(spawnCalls, [
		[process.execPath, process.argv.slice(1), {stdio: 'inherit'}]
	]);
	assert.strictEqual(electron.app.releaseSingleInstanceLockCalls, 1);
	assert.strictEqual(electron.app.relaunchCalls, 0);
	assert.deepStrictEqual(electron.app.exitCalls, [0]);
});

function testRelaunchFallback({defaultApp, isPackaged}) {
	const spawnCalls = [];
	const electron = createElectron({isPackaged});
	const {reloader, watcher} = loadReloader({electron, spawnCalls});

	withProcessState({defaultApp}, () => {
		reloader(createModuleObject());
		watcher.emit('change', 'main.js');
	});

	assert.deepStrictEqual(spawnCalls, []);
	assert.strictEqual(electron.app.releaseSingleInstanceLockCalls, 0);
	assert.strictEqual(electron.app.relaunchCalls, 1);
	assert.deepStrictEqual(electron.app.exitCalls, [0]);
}

testRelaunchFallback({defaultApp: false, isPackaged: false});
testRelaunchFallback({defaultApp: true, isPackaged: true});
