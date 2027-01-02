<script>
  import { tick } from 'svelte'
  let { give } = $props()
  let ids = $state(['a', 'b', 'c', 'd'])
  const rec = (node, i) => { node.said = i; return { update(n) { node.said = n }, destroy() { node.said = 'gone' } } }
  const own = (node) => { node.mounted = true; return { destroy() {} } }
  give({ async show(next) { ids = next; await tick() } })
</script>
<div>
  {#each ids as id, i (id)}
    <div data-id={id} use:own style="height:30px"><u use:own style="display:block"><b use:rec={i} style="display:block;height:10px;--i:{i}"></b></u></div>
  {/each}
</div>
