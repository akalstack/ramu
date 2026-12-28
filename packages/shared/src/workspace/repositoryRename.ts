/** Why a repository's folder cannot be renamed: a sentence to translate, with the values its {names} stand for. */
export interface FolderProblem {
  text: string
  values: Record<string, string>
}

/** Where a repository's folder would go when it is renamed too, and why it cannot, when it cannot. */
export interface RepositoryFolderPlan {
  from: string
  to: string
  problem: FolderProblem | null
}
