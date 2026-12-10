import { spawn } from 'node:child_process'
import { cp, mkdir, rm } from 'node:fs/promises'

const directory = 'quizz-data/e2e-audio-test'
await mkdir('quizz-data', { recursive: true })
await mkdir(directory, { recursive: false })
await cp('tests/fixtures/audio.mp3', `${directory}/audio.mp3`)
const server = spawn('npm', ['run', 'dev', '--', '--port', '4173'], { stdio: 'inherit', detached: true })

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    try {
      process.kill(-server.pid, signal)
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
  })
}
server.on('exit', async code => {
  await rm(directory, { recursive: true, force: true })
  process.exit(code ?? 0)
})
