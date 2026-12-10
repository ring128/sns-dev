import { type Topic } from '../lib/api'
import { useTopicViews } from '../lib/topicViews'
import { PostMenu } from './PostMenu'

export function TopicTags({ tags, onTag }: { tags: string[]; onTag: (tag: string) => void }) {
  return (
    <div className="topic-tags">
      {tags.map((tag) => (
        <button type="button" key={tag} className="text-button" onClick={() => onTag(tag)}>
          #{tag}
        </button>
      ))}
    </div>
  )
}

function TopicCard({
  topic,
  onOpen,
  onTag,
  viewerId,
  onDeleted,
}: {
  topic: Topic
  onOpen: (topic: Topic) => void
  onTag: (tag: string) => void
  viewerId: string | undefined
  onDeleted: (topic: Topic) => void
}) {
  const { ref, views } = useTopicViews<HTMLLIElement>(topic.id, topic.views)
  return (
    <li ref={ref} className="topic-card">
      <PostMenu
        kind="議題"
        id={topic.id}
        canDelete={!!viewerId && topic.authorId === viewerId}
        onDeleted={() => onDeleted(topic)}
      />
      <h2>
        <a
          className="topic-link"
          href={'/' + topic.id}
          onClick={(event) => {
            if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
              return
            event.preventDefault()
            onOpen(topic)
          }}
        >
          {topic.title}
        </a>
      </h2>
      <TopicTags tags={topic.tags ?? []} onTag={onTag} />
      <div className="topic-meta">
        <span>意見 {topic.opinionCount ?? 0}件</span>
        <span>閲覧 {views}回</span>
        <span>総共感 {topic.empathyCount ?? 0}件</span>
      </div>
    </li>
  )
}

export function TopicList({
  topics,
  onOpen,
  onTag,
  viewerId,
  onDeleted,
}: {
  topics: Topic[]
  onOpen: (topic: Topic) => void
  onTag: (tag: string) => void
  viewerId: string | undefined
  onDeleted: (topic: Topic) => void
}) {
  return (
    <ul className="topic-list">
      {topics.map((topic) => (
        <TopicCard
          key={topic.id}
          topic={topic}
          onOpen={onOpen}
          onTag={onTag}
          viewerId={viewerId}
          onDeleted={onDeleted}
        />
      ))}
    </ul>
  )
}
