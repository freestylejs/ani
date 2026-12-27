'use client'

import { ani } from '@freestylejs/ani-core/next'
import { useEffect, useRef } from 'react'

const GRID_SIZE = 100
const CELL_SIZE = 2
const GAP = 2
const TOTAL_SIZE = GRID_SIZE * (CELL_SIZE + GAP)

const RIPPLE_SPEED = 0.25
const RIPPLE_FREQUENCY = 0.1
const RIPPLE_DECAY = 3000
const RIPPLE_AMPLITUDE = 15
const MAX_RIPPLES = 20 // Hard limit for WebGL uniform array

// --- Shaders ---

const VERTEX_SHADER = `
precision mediump float;

attribute vec2 a_position;
attribute vec3 a_animState; // x: scale, y: opacity, z: translateY

uniform vec2 u_resolution;
uniform float u_time;

// Ripple Uniforms
uniform vec3 u_ripples[${MAX_RIPPLES}]; // x, y, startTime
uniform int u_rippleCount;

varying vec4 v_color;
varying float v_opacity;

// Constants for simulation
const float RIPPLE_SPEED = ${RIPPLE_SPEED};
const float RIPPLE_DECAY = ${RIPPLE_DECAY}.0;
const float RIPPLE_FREQ = ${RIPPLE_FREQUENCY};
const float RIPPLE_AMP = ${RIPPLE_AMPLITUDE}.0;

// Simple Hue to RGB for the red spectrum
vec3 redGradient(float energy) {
    // Approximate the original OKLCH logic:
    // Low energy = Dark Red, High energy = Brighter/Pinker
    vec3 c1 = vec3(1.0, 0.05, 0.1); // Deep Red
    vec3 c2 = vec3(1.0, 0.4, 0.5);   // Bright Pink/Red
    return mix(c1, c2, clamp(energy, 0.0, 1.0));
}

void main() {
    vec2 pos = a_position;
    float baseScale = a_animState.x;
    float baseOpacity = a_animState.y;
    float baseTransY = a_animState.z;

    float rippleOffsetScale = 0.0;
    float rippleOffsetY = 0.0;

    // GPU Ripple Logic
    for(int i = 0; i < ${MAX_RIPPLES}; i++) {
        if (i >= u_rippleCount) break;
        
        vec3 ripple = u_ripples[i];
        float dx = pos.x - ripple.x;
        float dy = pos.y - ripple.y;
        float dist = sqrt(dx * dx + dy * dy);
        
        float t = u_time - ripple.z; // u_time = now
        
        if (t > 0.0 && t < RIPPLE_DECAY) {
            float waveRadius = t * RIPPLE_SPEED;
            float distToWave = dist - waveRadius;
            
            // Logic: if (distToWave < 0 && distToWave > -80)
            if (distToWave < 0.0 && distToWave > -80.0) {
                float fade = 1.0 - (t / RIPPLE_DECAY);
                float force = cos(distToWave * RIPPLE_FREQ) * fade;
                
                rippleOffsetScale += force * 0.15;
                rippleOffsetY += force * -RIPPLE_AMP;
            }
        }
    }

    // Apply Transformations
    float totalY = pos.y + baseTransY + rippleOffsetY;
    float totalScale = max(0.1, baseScale + rippleOffsetScale);

    // Convert to Clip Space (-1.0 to 1.0)
    // 1. Normalize to 0..1
    vec2 zeroToOne = vec2(pos.x, totalY) / u_resolution;
    // 2. Convert to 0..2
    vec2 zeroToTwo = zeroToOne * 2.0;
    // 3. Convert to -1..1 (flip Y for webgl)
    vec2 clipSpace = zeroToTwo - 1.0;
    gl_Position = vec4(clipSpace * vec2(1, -1), 0, 1);

    // Point Size matches the cell size * scale
    gl_PointSize = ${CELL_SIZE.toFixed(1)} * totalScale * 2.0; // *2.0 for pixel density factor visual tweak

    // Color Calculation
    float energy = min(1.0, abs(rippleOffsetY) / 8.0);
    v_color = vec4(redGradient(energy), 1.0);
    v_opacity = baseOpacity;
}
`

const FRAGMENT_SHADER = `
precision mediump float;

varying vec4 v_color;
varying float v_opacity;

void main() {
    // Circular Point Sprite logic
    vec2 coord = gl_PointCoord - vec2(0.5);
    float dist = length(coord);

    // Smooth circle edge
    float alpha = 1.0 - smoothstep(0.45, 0.5, dist);
    
    if (alpha < 0.01) discard;

    gl_FragColor = vec4(v_color.rgb, v_opacity * alpha);
}
`

const isInsideHeart = (x: number, y: number) => {
    const yy = -(y + 0.0)
    const xx = x * 1
    return Math.pow(xx * xx + yy * yy - 1, 3) - xx * xx * Math.pow(yy, 3) <= 0
}

/** A point of the heart, and how long after the first one it beats. */
interface Cell {
    x: number
    y: number
    delay: number
}

const REST = { scale: 1, opacity: 0.3, translateY: 0 }
const TURN = 1.75
const BEAT = 0.4
const thump = ani.spring({ duration: BEAT, bounce: 0.6 })

/** One point's motion: waits for its turn, swells, falls back and rests. */
const beating = (delay: number) =>
    ani.loop(
        ani.sequence([
            ani.delay(delay),
            ani.to({ scale: 2.15, opacity: 1, translateY: -15 }, thump),
            ani.to(REST, thump),
            ani.delay(Math.max(0, TURN - 2 * BEAT - delay)),
        ])
    )

const cells: Cell[] = []
for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
        const x = (col / (GRID_SIZE - 1)) * 3 - 1.5
        const y = (row / (GRID_SIZE - 1)) * 3 - 1.6
        if (!isInsideHeart(x, y)) continue
        cells.push({
            x: col * (CELL_SIZE + GAP) + CELL_SIZE / 2,
            y: row * (CELL_SIZE + GAP) + CELL_SIZE / 2,
            delay: Math.sin(Math.sqrt(Math.hypot(x, y))),
        })
    }
}

interface Ripple {
    x: number
    y: number
    startTime: number
}

export const HeartBeatingDemo = () => {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const ripplesRef = useRef<Ripple[]>([])

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const gl = canvas.getContext('webgl', {
            alpha: true,
            premultipliedAlpha: false,
            antialias: false,
        })
        if (!gl) return

        // 1. Setup Canvas Size
        const dpr = window.devicePixelRatio || 1
        canvas.width = TOTAL_SIZE * dpr
        canvas.height = TOTAL_SIZE * dpr
        gl.viewport(0, 0, canvas.width, canvas.height)

        // Enable blending for transparency
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)

        // 2. Compile Shaders
        const createShader = (type: number, source: string) => {
            const shader = gl.createShader(type)!
            gl.shaderSource(shader, source)
            gl.compileShader(shader)
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                gl.deleteShader(shader)
                return null
            }
            return shader
        }

        const vert = createShader(gl.VERTEX_SHADER, VERTEX_SHADER)
        const frag = createShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
        if (!vert || !frag) return

        const program = gl.createProgram()!
        gl.attachShader(program, vert)
        gl.attachShader(program, frag)
        gl.linkProgram(program)
        gl.useProgram(program)

        // 3. Create Buffers

        // Static Position Buffer (x, y) - only uploaded once
        const posData = new Float32Array(cells.flatMap(({ x, y }) => [x, y]))

        const positionBuffer = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, posData, gl.STATIC_DRAW)

        const aPosition = gl.getAttribLocation(program, 'a_position')
        gl.enableVertexAttribArray(aPosition)
        gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 0, 0)

        // Dynamic Animation Buffer (scale, opacity, translateY) - updated every frame
        const animData = new Float32Array(cells.length * 3)
        const animBuffer = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, animBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, animData, gl.DYNAMIC_DRAW) // DYNAMIC_DRAW for frequent updates

        const aAnimState = gl.getAttribLocation(program, 'a_animState')
        gl.enableVertexAttribArray(aAnimState)
        // Stride is 0 (tightly packed), offset 0
        gl.vertexAttribPointer(aAnimState, 3, gl.FLOAT, false, 0, 0)

        // Uniform Locations
        const uResolution = gl.getUniformLocation(program, 'u_resolution')
        const uTime = gl.getUniformLocation(program, 'u_time')
        const uRippleCount = gl.getUniformLocation(program, 'u_rippleCount')
        const uRipples = gl.getUniformLocation(program, 'u_ripples')

        // 4. The motion: one list, a value for each point
        const beats = ani.list(REST, { count: cells.length })
        beats.onUpdate(({ value }) => {
            value.forEach(({ scale, opacity, translateY }, i) => {
                animData[i * 3] = scale
                animData[i * 3 + 1] = opacity
                animData[i * 3 + 2] = translateY
            })
        })
        beats.to((i) => beating(cells[i].delay))

        // 5. Render Loop
        let animationFrameId: number
        const render = () => {
            const now = performance.now()

            // Cleanup old ripples
            for (let i = ripplesRef.current.length - 1; i >= 0; i--) {
                if (now - ripplesRef.current[i].startTime > RIPPLE_DECAY) {
                    ripplesRef.current.splice(i, 1)
                }
            }

            // Prepare Ripple Data for Uniforms
            const ripples = ripplesRef.current
            const activeRippleCount = Math.min(ripples.length, MAX_RIPPLES)
            const rippleUniformData = new Float32Array(MAX_RIPPLES * 3) // Flattened vec3 array

            for (let i = 0; i < activeRippleCount; i++) {
                // [x, y, t]
                rippleUniformData[i * 3 + 0] = ripples[i].x
                rippleUniformData[i * 3 + 1] = ripples[i].y
                rippleUniformData[i * 3 + 2] = ripples[i].startTime
            }

            // Upload dynamic data to GPU
            gl.bindBuffer(gl.ARRAY_BUFFER, animBuffer)
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, animData)

            // Reset attrib pointer for safety if other buffers were bound (optional here but good practice)
            gl.vertexAttribPointer(aAnimState, 3, gl.FLOAT, false, 0, 0)

            // Update Uniforms
            gl.uniform2f(uResolution, TOTAL_SIZE, TOTAL_SIZE)
            gl.uniform1f(uTime, now)
            gl.uniform1i(uRippleCount, activeRippleCount)
            gl.uniform3fv(uRipples, rippleUniformData)

            // Draw
            gl.clearColor(0, 0, 0, 0)
            gl.clear(gl.COLOR_BUFFER_BIT)
            gl.drawArrays(gl.POINTS, 0, cells.length)

            animationFrameId = requestAnimationFrame(render)
        }

        render()

        return () => {
            cancelAnimationFrame(animationFrameId)
            beats.dispose()

            // WebGL Cleanup
            gl.deleteProgram(program)
            gl.deleteShader(vert)
            gl.deleteShader(frag)
            gl.deleteBuffer(positionBuffer)
            gl.deleteBuffer(animBuffer)
        }
    }, [])

    const handleInteraction = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const now = performance.now()
        const rect = e.currentTarget.getBoundingClientRect()
        const x = (e.clientX - rect.left) * (TOTAL_SIZE / rect.width)
        const y = (e.clientY - rect.top) * (TOTAL_SIZE / rect.height)

        // Add a new ripple source
        ripplesRef.current.push({
            x,
            y,
            startTime: now,
        })
    }

    return (
        <div className="flex items-center justify-center bg-transparent">
            <canvas
                ref={canvasRef}
                onPointerDown={handleInteraction}
                style={{
                    width: TOTAL_SIZE,
                    height: TOTAL_SIZE,
                    cursor: 'pointer',
                    touchAction: 'none',
                }}
            />
        </div>
    )
}

export const heartBeatingCode = `
// WebGL for high performance rendering

import { ani } from '@freestylejs/ani-core/next'
import { useEffect, useRef } from 'react'

const GRID_SIZE = 100
const CELL_SIZE = 2
const GAP = 2
const TOTAL_SIZE = GRID_SIZE * (CELL_SIZE + GAP)

const RIPPLE_SPEED = 0.2
const RIPPLE_FREQUENCY = 0.1
const RIPPLE_DECAY = 3000
const RIPPLE_AMPLITUDE = 15
const MAX_RIPPLES = 20 // Hard limit for WebGL uniform array

const VERTEX_SHADER = \`
precision mediump float;

attribute vec2 a_position;
attribute vec3 a_animState; // x: scale, y: opacity, z: translateY

uniform vec2 u_resolution;
uniform float u_time;

// Ripple Uniforms
uniform vec3 u_ripples[\${MAX_RIPPLES}]; // x, y, startTime
uniform int u_rippleCount;

varying vec4 v_color;
varying float v_opacity;

// Constants for simulation
const float RIPPLE_SPEED = \${RIPPLE_SPEED};
const float RIPPLE_DECAY = \${RIPPLE_DECAY}.0;
const float RIPPLE_FREQ = \${RIPPLE_FREQUENCY};
const float RIPPLE_AMP = \${RIPPLE_AMPLITUDE}.0;

// Simple Hue to RGB for the red spectrum
vec3 redGradient(float energy) {
    // Approximate the original OKLCH logic:
    // Low energy = Dark Red, High energy = Brighter/Pinker
    vec3 c1 = vec3(1.0, 0.05, 0.1); // Deep Red
    vec3 c2 = vec3(1.0, 0.4, 0.5);   // Bright Pink/Red
    return mix(c1, c2, clamp(energy, 0.0, 1.0));
}

void main() {
    vec2 pos = a_position;
    float baseScale = a_animState.x;
    float baseOpacity = a_animState.y;
    float baseTransY = a_animState.z;

    float rippleOffsetScale = 0.0;
    float rippleOffsetY = 0.0;

    // GPU Ripple Logic
    for(int i = 0; i < \${MAX_RIPPLES}; i++) {
        if (i >= u_rippleCount) break;
        
        vec3 ripple = u_ripples[i];
        float dx = pos.x - ripple.x;
        float dy = pos.y - ripple.y;
        float dist = sqrt(dx * dx + dy * dy);
        
        float t = u_time - ripple.z; // u_time = now
        
        if (t > 0.0 && t < RIPPLE_DECAY) {
            float waveRadius = t * RIPPLE_SPEED;
            float distToWave = dist - waveRadius;
            
            // Logic: if (distToWave < 0 && distToWave > -80)
            if (distToWave < 0.0 && distToWave > -80.0) {
                float fade = 1.0 - (t / RIPPLE_DECAY);
                float force = cos(distToWave * RIPPLE_FREQ) * fade;
                
                rippleOffsetScale += force * 0.15;
                rippleOffsetY += force * -RIPPLE_AMP;
            }
        }
    }

    // Apply Transformations
    float totalY = pos.y + baseTransY + rippleOffsetY;
    float totalScale = max(0.1, baseScale + rippleOffsetScale);

    // Convert to Clip Space (-1.0 to 1.0)
    // 1. Normalize to 0..1
    vec2 zeroToOne = vec2(pos.x, totalY) / u_resolution;
    // 2. Convert to 0..2
    vec2 zeroToTwo = zeroToOne * 2.0;
    // 3. Convert to -1..1 (flip Y for webgl)
    vec2 clipSpace = zeroToTwo - 1.0;
    gl_Position = vec4(clipSpace * vec2(1, -1), 0, 1);

    // Point Size matches the cell size * scale
    gl_PointSize = \${CELL_SIZE.toFixed(1)} * totalScale * 2.0; // *2.0 for pixel density factor visual tweak

    // Color Calculation
    float energy = min(1.0, abs(rippleOffsetY) / 8.0);
    v_color = vec4(redGradient(energy), 1.0);
    v_opacity = baseOpacity;
}
\`

const FRAGMENT_SHADER = \`
precision mediump float;

varying vec4 v_color;
varying float v_opacity;

void main() {
    // Circular Point Sprite logic
    vec2 coord = gl_PointCoord - vec2(0.5);
    float dist = length(coord);

    // Smooth circle edge
    float alpha = 1.0 - smoothstep(0.45, 0.5, dist);
    
    if (alpha < 0.01) discard;

    gl_FragColor = vec4(v_color.rgb, v_opacity * alpha);
}
\`

const isInsideHeart = (x: number, y: number) => {
    const yy = -(y + 0.0)
    const xx = x * 1
    return Math.pow(xx * xx + yy * yy - 1, 3) - xx * xx * Math.pow(yy, 3) <= 0
}

/** A point of the heart, and how long after the first one it beats. */
interface Cell {
    x: number
    y: number
    delay: number
}

const REST = { scale: 1, opacity: 0.3, translateY: 0 }
const TURN = 1.75
const BEAT = 0.4
const thump = ani.spring({ duration: BEAT, bounce: 0.6 })

/** One point's motion: waits for its turn, swells, falls back and rests. */
const beating = (delay: number) =>
    ani.loop(
        ani.sequence([
            ani.delay(delay),
            ani.to({ scale: 2.15, opacity: 1, translateY: -15 }, thump),
            ani.to(REST, thump),
            ani.delay(Math.max(0, TURN - 2 * BEAT - delay)),
        ])
    )

const cells: Cell[] = []
for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
        const x = (col / (GRID_SIZE - 1)) * 3 - 1.5
        const y = (row / (GRID_SIZE - 1)) * 3 - 1.6
        if (!isInsideHeart(x, y)) continue
        cells.push({
            x: col * (CELL_SIZE + GAP) + CELL_SIZE / 2,
            y: row * (CELL_SIZE + GAP) + CELL_SIZE / 2,
            delay: Math.sin(Math.sqrt(Math.hypot(x, y))),
        })
    }
}

interface Ripple {
    x: number
    y: number
    startTime: number
}

export const HeartBeatingDemo = () => {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const ripplesRef = useRef<Ripple[]>([])

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const gl = canvas.getContext('webgl', {
            alpha: true,
            premultipliedAlpha: false,
            antialias: false,
        })
        if (!gl) return

        // 1. Setup Canvas Size
        const dpr = window.devicePixelRatio || 1
        canvas.width = TOTAL_SIZE * dpr
        canvas.height = TOTAL_SIZE * dpr
        gl.viewport(0, 0, canvas.width, canvas.height)

        // Enable blending for transparency
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)

        // 2. Compile Shaders
        const createShader = (type: number, source: string) => {
            const shader = gl.createShader(type)!
            gl.shaderSource(shader, source)
            gl.compileShader(shader)
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                gl.deleteShader(shader)
                return null
            }
            return shader
        }

        const vert = createShader(gl.VERTEX_SHADER, VERTEX_SHADER)
        const frag = createShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
        if (!vert || !frag) return

        const program = gl.createProgram()!
        gl.attachShader(program, vert)
        gl.attachShader(program, frag)
        gl.linkProgram(program)
        gl.useProgram(program)

        // 3. Create Buffers

        // Static Position Buffer (x, y) - only uploaded once
        const posData = new Float32Array(cells.flatMap(({ x, y }) => [x, y]))

        const positionBuffer = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, posData, gl.STATIC_DRAW)

        const aPosition = gl.getAttribLocation(program, 'a_position')
        gl.enableVertexAttribArray(aPosition)
        gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 0, 0)

        // Dynamic Animation Buffer (scale, opacity, translateY) - updated every frame
        const animData = new Float32Array(cells.length * 3)
        const animBuffer = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, animBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, animData, gl.DYNAMIC_DRAW) // DYNAMIC_DRAW for frequent updates

        const aAnimState = gl.getAttribLocation(program, 'a_animState')
        gl.enableVertexAttribArray(aAnimState)
        // Stride is 0 (tightly packed), offset 0
        gl.vertexAttribPointer(aAnimState, 3, gl.FLOAT, false, 0, 0)

        // Uniform Locations
        const uResolution = gl.getUniformLocation(program, 'u_resolution')
        const uTime = gl.getUniformLocation(program, 'u_time')
        const uRippleCount = gl.getUniformLocation(program, 'u_rippleCount')
        const uRipples = gl.getUniformLocation(program, 'u_ripples')

        // 4. The motion: one list, a value for each point
        const beats = ani.list(REST, { count: cells.length })
        beats.onUpdate(({ value }) => {
            value.forEach(({ scale, opacity, translateY }, i) => {
                animData[i * 3] = scale
                animData[i * 3 + 1] = opacity
                animData[i * 3 + 2] = translateY
            })
        })
        beats.to((i) => beating(cells[i].delay))

        // 5. Render Loop
        let animationFrameId: number
        const render = () => {
            const now = performance.now()

            // Cleanup old ripples
            for (let i = ripplesRef.current.length - 1; i >= 0; i--) {
                if (now - ripplesRef.current[i].startTime > RIPPLE_DECAY) {
                    ripplesRef.current.splice(i, 1)
                }
            }

            // Prepare Ripple Data for Uniforms
            const ripples = ripplesRef.current
            const activeRippleCount = Math.min(ripples.length, MAX_RIPPLES)
            const rippleUniformData = new Float32Array(MAX_RIPPLES * 3) // Flattened vec3 array

            for (let i = 0; i < activeRippleCount; i++) {
                // [x, y, t]
                rippleUniformData[i * 3 + 0] = ripples[i].x
                rippleUniformData[i * 3 + 1] = ripples[i].y
                rippleUniformData[i * 3 + 2] = ripples[i].startTime
            }

            // Upload dynamic data to GPU
            gl.bindBuffer(gl.ARRAY_BUFFER, animBuffer)
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, animData)

            // Reset attrib pointer for safety if other buffers were bound (optional here but good practice)
            gl.vertexAttribPointer(aAnimState, 3, gl.FLOAT, false, 0, 0)

            // Update Uniforms
            gl.uniform2f(uResolution, TOTAL_SIZE, TOTAL_SIZE)
            gl.uniform1f(uTime, now)
            gl.uniform1i(uRippleCount, activeRippleCount)
            gl.uniform3fv(uRipples, rippleUniformData)

            // Draw
            gl.clearColor(0, 0, 0, 0)
            gl.clear(gl.COLOR_BUFFER_BIT)
            gl.drawArrays(gl.POINTS, 0, cells.length)

            animationFrameId = requestAnimationFrame(render)
        }

        render()

        return () => {
            cancelAnimationFrame(animationFrameId)
            beats.dispose()

            // WebGL Cleanup
            gl.deleteProgram(program)
            gl.deleteShader(vert)
            gl.deleteShader(frag)
            gl.deleteBuffer(positionBuffer)
            gl.deleteBuffer(animBuffer)
        }
    }, [])

    const handleInteraction = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const now = performance.now()
        const rect = e.currentTarget.getBoundingClientRect()
        const x = (e.clientX - rect.left) * (TOTAL_SIZE / rect.width)
        const y = (e.clientY - rect.top) * (TOTAL_SIZE / rect.height)

        // Add a new ripple source
        ripplesRef.current.push({
            x,
            y,
            startTime: now,
        })
    }

    return (
        <div className="flex items-center justify-center bg-transparent">
            <canvas
                ref={canvasRef}
                onPointerDown={handleInteraction}
                style={{
                    width: TOTAL_SIZE,
                    height: TOTAL_SIZE,
                    cursor: 'pointer',
                    touchAction: 'none',
                }}
            />
        </div>
    )
}
`
