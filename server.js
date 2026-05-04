const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const { spawn } = require('child_process');

const exePath = path.join(__dirname, 'MouseController.exe');
console.log('Attempting to spawn:', exePath);

let mouse;

function spawnMouseController() {
    mouse = spawn(exePath, [], { 
        stdio: ['pipe', 'inherit', 'inherit'],
        windowsVerbatimArguments: true 
    });

    mouse.on('error', (err) => {
        console.error('Failed to start MouseController.exe:', err);
    });

    mouse.on('exit', (code) => {
        console.log(`MouseController.exe exited with code ${code}. Restarting...`);
        setTimeout(spawnMouseController, 1000);
    });
}

spawnMouseController();

function sendCommand(obj) {
    if (!mouse || !mouse.stdin || mouse.killed) return;
    try {
        mouse.stdin.write(JSON.stringify(obj) + '\n');
    } catch (e) {
        console.error('Error writing to MouseController stdin:', e);
    }
}

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public')));

// DEBUG: Log all connection attempts
server.on('upgrade', (request, socket, head) => {
    console.log(`[DEBUG] Incoming upgrade request from ${request.connection.remoteAddress}`);
});

wss.on('connection', (ws, req) => {
    console.log(`[DEBUG] Tablet connected from ${req.connection.remoteAddress}`);
    
    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            sendCommand(data);
        } catch (e) {
            console.error('Message handling error:', e);
        }
    });

    ws.on('close', () => {
        console.log('Tablet disconnected');
    });
});

const PORT = 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`
=========================================
   USB TRACKPAD SERVER RUNNING
=========================================
1. Connect tablet via USB.
2. Enable USB Debugging.
3. Run: adb reverse tcp:3000 tcp:3000
4. Open http://localhost:3000 on tablet browser.
=========================================
    `);
});
