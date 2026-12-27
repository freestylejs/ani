'use client'

import { ani } from '@freestylejs/ani-core/next'
import { useAni, useAniList } from '@freestylejs/ani-react/next'
import { useEffect, useRef, useState } from 'react'
import { rand } from '@/lib/math/rand'
import { APPEAR, HIDDEN } from './appear'

interface Tile {
    top: number
    left: number
    size: number
    color: string
}

const springy = ani.spring({ duration: 0.5, bounce: 0.5 })
const soft = ani.spring({ duration: 0.72, bounce: 0.21 })

// each key goes its own way, all at once
const wobble = ani.loop(
    ani.parallel([
        ani.to(ani.sequence([{ scale: 1.5 }, { scale: 1 }]), springy),
        ani.to(
            ani.sequence([
                ani.set({ rotate: 0 }),
                { rotate: 180 },
                { rotate: 360 },
            ]),
            springy
        ),
        ani.to(
            ani.sequence([{ borderRadius: 50 }, { borderRadius: 10 }]),
            springy
        ),
        ani.to(ani.sequence([{ skewX: -20 }, { skewX: 0 }]), soft),
        ani.to(
            ani.sequence([{ translateX: -50 }, { translateX: 50 }]),
            ani.spring({ duration: 1, bounce: 0.21 })
        ),
    ])
)

const REST = { scale: 1, rotate: 0, borderRadius: 8, skewX: 0, translateX: 0 }

const randomPose = () => ({
    scale: rand([0.5, 1.5]),
    rotate: rand([0, 10]),
    borderRadius: rand([0, 20]),
    skewX: rand([0, 10]),
    translateX: rand([-100, 100]),
})

const randomTile = (width: number, height: number): Tile => {
    const channel = () => Math.floor(rand([0, 255]))
    return {
        top: rand([0, height]),
        left: rand([0, width]),
        size: rand([35, 75]),
        color: `rgb(${channel()},${channel()},${channel()})`,
    }
}

export const ParallelDemo = ({ count = 5 }: { count?: number }) => {
    const area = useRef<HTMLDivElement>(null)
    const [places, setPlaces] = useState<Tile[]>([])

    const stage = useAni(HIDDEN, { to: APPEAR })
    const tiles = useAniList(REST, { count, engine: ani.browser })

    useEffect(() => {
        if (!area.current) return
        const { offsetWidth, offsetHeight } = area.current
        setPlaces(
            Array.from({ length: count }, () =>
                randomTile(offsetWidth, offsetHeight)
            )
        )
    }, [count])

    const start = (i: number) => {
        tiles.at(i).set(randomPose())
        tiles.at(i).to(wobble)
    }

    return (
        <div ref={area} className="relative size-full">
            <div ref={stage.ref} style={stage.style} className="size-full">
                {places.map(({ top, left, size, color }, i) => (
                    <div
                        key={i}
                        ref={tiles.ref(i)}
                        onPointerDown={() => start(i)}
                        style={{
                            ...tiles.style(i),
                            top,
                            left,
                            width: size,
                            height: size,
                            backgroundColor: color,
                        }}
                        className="absolute cursor-pointer brightness-100 transition-[filter] hover:brightness-75"
                    />
                ))}
            </div>
        </div>
    )
}

export const parallelCode = `
const springy = ani.spring({ duration: 0.5, bounce: 0.5 })
const soft = ani.spring({ duration: 0.72, bounce: 0.21 })

// each key goes its own way, all at once
const wobble = ani.loop(
    ani.parallel([
        ani.to(ani.sequence([{ scale: 1.5 }, { scale: 1 }]), springy),
        ani.to(
            ani.sequence([
                ani.set({ rotate: 0 }),
                { rotate: 180 },
                { rotate: 360 },
            ]),
            springy
        ),
        ani.to(
            ani.sequence([{ borderRadius: 50 }, { borderRadius: 10 }]),
            springy
        ),
        ani.to(ani.sequence([{ skewX: -20 }, { skewX: 0 }]), soft),
        ani.to(
            ani.sequence([{ translateX: -50 }, { translateX: 50 }]),
            ani.spring({ duration: 1, bounce: 0.21 })
        ),
    ])
)

const REST = { scale: 1, rotate: 0, borderRadius: 8, skewX: 0, translateX: 0 }

const randomPose = () => ({
    scale: rand([0.5, 1.5]),
    rotate: rand([0, 10]),
    borderRadius: rand([0, 20]),
    skewX: rand([0, 10]),
    translateX: rand([-100, 100]),
})

const ParallelDemo = ({ places }: { places: Tile[] }) => {
    const tiles = useAniList(REST, {
        count: places.length,
        engine: ani.browser,
    })

    const start = (i: number) => {
        tiles.at(i).set(randomPose())
        tiles.at(i).to(wobble)
    }

    return places.map(({ top, left, size, color }, i) => (
        <div
            key={i}
            ref={tiles.ref(i)}
            onPointerDown={() => start(i)}
            className="absolute"
            style={{
                ...tiles.style(i),
                top,
                left,
                width: size,
                height: size,
                backgroundColor: color,
            }}
        />
    ))
}
`
