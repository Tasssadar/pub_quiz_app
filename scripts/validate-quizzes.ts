import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseQuizYaml } from '../app/utils/quiz-validation.ts'

const directory = join(process.cwd(), 'quizzes')
const filenames = (await readdir(directory))
  .filter(filename => /\.ya?ml$/i.test(filename))
  .sort((left, right) => left.localeCompare(right))

if (filenames.length === 0) {
  throw new Error('The quizzes directory must contain at least one .yaml or .yml file.')
}

const ids = new Map<string, string>()
for (const filename of filenames) {
  const source = await readFile(join(directory, filename), 'utf8')
  try {
    const quiz = parseQuizYaml(source)
    const existing = ids.get(quiz.id)
    if (existing) throw new Error(`Duplicate quiz ID "${quiz.id}" also used by ${existing}.`)
    ids.set(quiz.id, filename)
  } catch (error) {
    throw new Error(`${filename}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
}

console.info(`Validated ${filenames.length} bundled quiz file(s).`)
