const canvas = document.getElementById("temperatureChart");
const ctx = canvas.getContext("2d");

const cpuCanvas = document.getElementById("cpuChart");
const cpuCtx = cpuCanvas.getContext("2d");

const temperatureDisplay = document.getElementById("temperature");
const minimumDisplay = document.getElementById("minimum");
const maximumDisplay = document.getElementById("maximum");
const cpuDisplay = document.getElementById("cpuUsage");
const statusDisplay = document.getElementById("status");

const temperatures = [];
const cpuReadings = [];

const MAX_READINGS = 60;

// Update the connection status indicator
function setStatus(state) {
    statusDisplay.textContent = state.toUpperCase();
    statusDisplay.className = state;
}

// Retrieve live system telemetry from the C++ API
async function getTelemetry() {
    const controller = new AbortController();

    const timeout = setTimeout(() => {
        controller.abort();
    }, 3000);

    try {
        const response = await fetch("/telemetry", {
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error("Telemetry request failed");
        }

        const data = await response.json();

        return data;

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

// Draw a reusable telemetry graph
function drawGraph(canvas, ctx, readings, options) {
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

    if (readings.length === 0) {
        return;
    }

    const data = options.smooth
        ? smoothReadings(readings)
        : readings;

    let minY;
    let maxY;

    // Select fixed or dynamic vertical scaling
    if (options.fixedScale) {
        minY = options.minY;
        maxY = options.maxY;
    } else {
        const lowest = Math.min(...data);
        const highest = Math.max(...data);

        const center = (lowest + highest) / 2;
        const range = Math.max(4, highest - lowest + 2);

        minY = center - range / 2;
        maxY = center + range / 2;
    }

    const range = maxY - minY;

    // Draw grid and axis labels
    ctx.strokeStyle = "#334155";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "12px Arial";
    ctx.lineWidth = 1;

    for (let i = 0; i <= 5; i++) {
        const y = top + (i / 5) * graphHeight;
        const value = maxY - (i / 5) * range;

        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
        ctx.stroke();

        ctx.fillText(
            value.toFixed(options.decimals) + options.unit,
            5,
            y + 4
        );
    }

    // Draw telemetry line
    ctx.strokeStyle = options.color;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    ctx.beginPath();

    data.forEach((value, index) => {
        const x = data.length === 1
            ? left
            : left + (index / (data.length - 1)) * graphWidth;

        const y = bottom -
            ((value - minY) / range) * graphHeight;

        if (index === 0) {
            ctx.moveTo(x, y);
        } else {
            ctx.lineTo(x, y);
        }
    });

    ctx.stroke();
}

// Draw all telemetry graphs
function drawGraphs() {
    drawGraph(canvas, ctx, temperatures, {
        smooth: true,
        fixedScale: false,
        color: "#f59e0b",
        decimals: 1,
        unit: "°C"
    });

    drawGraph(cpuCanvas, cpuCtx, cpuReadings, {
        smooth: false,
        fixedScale: true,
        minY: 0,
        maxY: 100,
        color: "#38bdf8",
        decimals: 0,
        unit: "%"
    });
}

// Update dashboard and handle connection errors
async function updateDashboard() {
    try {
        const data = await getTelemetry();

        const temperature = data.temperature;
        const cpuUsage = data.cpu_usage;

        if (!Number.isFinite(temperature)) {
            throw new Error("Invalid temperature reading");
        }

        // Store temperature history
        temperatures.push(temperature);

        if (temperatures.length > MAX_READINGS) {
            temperatures.shift();
        }

        // Update temperature statistics
        temperatureDisplay.textContent = temperature.toFixed(2);
        minimumDisplay.textContent =
            Math.min(...temperatures).toFixed(2);
        maximumDisplay.textContent =
            Math.max(...temperatures).toFixed(2);

        // Store and display valid CPU readings
        if (Number.isFinite(cpuUsage) &&
            cpuUsage >= 0 && cpuUsage <= 100) {

            cpuReadings.push(cpuUsage);

            if (cpuReadings.length > MAX_READINGS) {
                cpuReadings.shift();
            }

            cpuDisplay.textContent = cpuUsage.toFixed(2);
        } else {
            cpuDisplay.textContent = "--";
        }

        drawGraphs();
        setStatus("live");

    } catch (error) {
        setStatus("offline");
        temperatureDisplay.textContent = "--";
        cpuDisplay.textContent = "--";
        console.error("Telemetry error:", error);

    } finally {
        setTimeout(updateDashboard, 1000);
    }
}

window.addEventListener("resize", drawGraphs);

updateDashboard();