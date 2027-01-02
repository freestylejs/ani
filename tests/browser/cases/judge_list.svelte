<script>
  import { ani } from '@freestylejs/ani-core'
  import { useAniList } from '@freestylejs/ani-svelte'
  import { createPresence } from '@freestylejs/ani-layout'
  import { tick } from 'svelte'
  let { clock, group, line, ends, give } = $props()
  let ids = $state(['a', 'b', 'c', 'd'])
  let goal = $state(0)
  const rows = useAniList({ opacity: 1, translateX: 0 }, { to: () => (i) => ({ opacity: 1 - goal / 10, translateX: goal * 10 + i }), transition: line, clock, count: () => ids.length })
  const part = (node) => ({ destroy: group.add(node) })
  const own = (node) => {
    const p = createPresence(node, { enter: ani.to({ opacity: 1 }, line), exit: ani.to({ opacity: 0 }, line) }, { clock })
    node.leave = () => p.exit()
    return { destroy: () => p.dispose() }
  }
  give({
    async show(next) { group.capture(); ids = next; await tick(); return group.flush() },
    goal(x) { goal = x },
    async leave(id) {
      const node = document.querySelector(`[data-id="${id}"]`)
      const how = await node.leave()
      ends.push([id, how])
      group.capture(); ids = ids.filter((x) => x !== id); await tick(); void group.flush()
    },
  })
</script>
<div>
  {#each ids as id, i (id)}
    <div data-id={id} use:part style="height:30px"><u use:own style="display:block"><b use:rows.ref={i} style="display:block;height:10px;{rows.style(i)}"></b></u></div>
  {/each}
</div>
