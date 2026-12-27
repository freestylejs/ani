import { type AniValue, ani } from '@freestylejs/ani-core'
import { useAni } from '@freestylejs/ani-vue'
import { defineComponent, h, onMounted, type PropType } from 'vue'

/** What the page reads back from the component. */
export interface BoxProbe {
    card?: AniValue<{ translateX: number; opacity: number }>
    mounted?: boolean
}

/** Also rendered to a string in Node, so it must render the same on both sides. */
export const Box = defineComponent({
    props: { probe: Object as PropType<BoxProbe> },
    setup({ probe }) {
        const card = useAni(
            { translateX: 0, opacity: 0.5 },
            { transition: ani.curve({ duration: 0.2, ease: 'linear' }) }
        )
        onMounted(() => {
            if (!probe) return
            probe.card = card
            probe.mounted = true
        })
        return () => h('div', { ref: card.ref, style: card.style })
    },
})
