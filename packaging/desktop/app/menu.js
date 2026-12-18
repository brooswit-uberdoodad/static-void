'use strict'
const api = window.staticVoidDesktop
const $ = id => document.getElementById(id)
const status = (text, error = false) => { $('status').textContent = text; $('status').className = error ? 'error' : '' }
const buttons = () => document.querySelectorAll('button')

async function go(mode, address) {
  for (const b of buttons()) b.disabled = true
  status(mode === 'join' ? 'Joining…' : 'Starting the world…')
  try { location.href = await api.play(mode, address) }
  catch (error) {
    status(String(error.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true)
    for (const b of buttons()) b.disabled = false
  }
}

$('solo').onclick = () => go('solo')
$('host').onclick = () => go('host')
$('join').onsubmit = event => { event.preventDefault(); go('join', $('address').value) }
api.lan().then(({title, addresses, port}) => {
  $('title').textContent = document.title = title
  $('lan').textContent = addresses.length
    ? `Others on your network join at ${addresses.map(a => port === 3000 ? a : `${a}:${port}`).join(' or ')}.`
    : 'No network found, so only solo is available.'
})
