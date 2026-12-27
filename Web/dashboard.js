const canvas = document.getElementById("temperatureChart");
const ctx = canvas.getContext("2d");
const temperatureDisplay = document.getElementById("temperature");
const minimumDisplay = document.getElementById("minimum");
const maximumDisplay = document.getElementById("maximum");
const statusDisplay = document.getElementById("status");
const temperatures = [];
const MAX_READINGS = 60;

// Update the connection status indicator
function setStatus(state) {
    statusDisplay.textContent = state.toUpperCase();
    statusDisplay.className = state;
}

// Retrieve live CPU temperature from the C++ API
async function getTemperature() {
    const controller = new AbortController();

    const timeout = setTimeout(() => {
        controller.abort();
    }, 3000);

    try {
        const response = await fetch("/temperature", {
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error("Temperature request failed");
        }

        const data = await response.json();

        return data.temperature;

    } finally {
        clearTimeout(timeout);
    }
}

// Smooth readings using a 3-point moving average
function smoothReadings(data) {
    return data.map((value, index) => {
        if (index === 0 || index === data.length - 1) {
            return value;
        }

        return (
            data[index - 1] +
            value +
            data[index + 1]
        ) / 3;
    });
}

// Draw the temperature graph
function drawGraph() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const pixelRatio = window.devicePixelRatio || 1;

    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);

    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const left = 50;
    const right = width - 20;
    const top = 20;
    const bottom = height - 35;

    const graphWidth = right - left;
    const graphHeight = bottom - top;

    if (temperatures.length === 0) {
        return;
    }

    const smooth = smoothReadings(temperatures);

    // Dynamic vertical scaling with a minimum 4-degree range
    const lowest = Math.min(...smooth);
    const highest = Math.max(...smooth);

    const center = (lowest + highest) / 2;
    const range = Math.max(4, highest - lowest + 2);

    const minY = center - range / 2;
    const maxY = center + range / 2;

    // Draw grid and temperature labels
    ctx.strokeStyle = "#334155";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "12px Arial";
    ctx.lineWidth = 1;

    for (let i = 0; i <= 5; i++) {
        const y = top + (i / 5) * graphHeight;
        const temperature = maxY - (i / 5) * range;

        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
        ctx.stroke();

        ctx.fillText(temperature.toFixed(1), 5, y + 4);
    }

    // Draw smoothed temperature line
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    ctx.beginPath();

    smooth.forEach((temperature, index) => {
        const x = temperatures.length === 1
            ? left
            : left + (index / (temperatures.length - 1)) * graphWidth;

        const y = bottom -
            ((temperature - minY) / range) * graphHeight;

        if (index === 0) {
            ctx.moveTo(x, y);
        } else {
            ctx.lineTo(x, y);
        }
    });

    ctx.stroke();
}

// Update dashboard once per second
// Update dashboard and handle connection errors
async function updateDashboard() {
    try {
        const temperature = await getTemperature();

        if (!Number.isFinite(temperature)) {
            throw new Error("Invalid temperature reading");
        }

        temperatures.push(temperature);

        if (temperatures.length > MAX_READINGS) {
            temperatures.shift();
        }

        temperatureDisplay.textContent = temperature.toFixed(2);
        minimumDisplay.textContent =
            Math.min(...temperatures).toFixed(2);
        maximumDisplay.textContent =
            Math.max(...temperatures).toFixed(2);

        drawGraph();
        setStatus("live");

    } catch (error) {
        setStatus("offline");
        temperatureDisplay.textContent = "--";
        console.error("Telemetry error:", error);

    } finally {
        setTimeout(updateDashboard, 1000);
    }
}

window.addEventListener("resize", drawGraph);

updateDashboard();