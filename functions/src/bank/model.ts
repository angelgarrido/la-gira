// The question bank's vocabulary (docs/design/question-bank.md). The string values are stored
// in the table and written in import files, so they never change once used.

export enum Domain { Music = 'music', Film = 'film' }

/** What a question can be about. Moviola will add its own kinds (film, person). */
export enum EntityKind { Artist = 'artist', Record = 'record', Song = 'song' }

export enum ArtistType { Person = 'person', Group = 'group' }

export enum RecordType { Album = 'album', Single = 'single', Ep = 'ep', Compilation = 'compilation' }

export enum QuestionKind {
	/** Shouted, the group judges */
	Open = 'open',
	/** Four options on the phones: the answer and three wrong ones */
	Choice = 'choice',
	/** The closest number wins */
	Number = 'number',
	TrueFalse = 'true-false',
	/** Dos verdades y una mentira: the answer is the lie, the options are the two truths */
	Truths = 'truths',
}

export enum Topic {
	Gossip = 'gossip',
	/** How a song was made, anecdotes */
	Story = 'story',
	Career = 'career',
	Record = 'record',
	Charts = 'charts',
	Live = 'live',
	Trivia = 'trivia',
}

export enum Difficulty { Easy = 'easy', Medium = 'medium', Hard = 'hard' }
