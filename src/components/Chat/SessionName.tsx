interface SessionNameProps {
  name: string
  style?: string
}

const SessionName = ({ name, style = '' }: SessionNameProps) => {
  return (
    <div>
      <span className={`session-name ${style}`} title={name}>
        {name}
      </span>
    </div>
  )
}

export default SessionName