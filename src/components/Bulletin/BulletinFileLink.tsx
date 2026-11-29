import { useDispatch } from 'react-redux'
import { IoAttachSharp } from "react-icons/io5"

import { filesize_format } from '../../lib/AppUtil'
import { SaveBulletinFile } from '../../store/sagas/messenger.actions'

const BulletinFileLink = ({ name, ext, size, hash }: { name: string; ext: string; size: number; hash: string }) => {

  const dispatch = useDispatch()

  return (
    <button className='flex flex-row justify-start file-link' title={filesize_format(size)} onClick={() => dispatch(SaveBulletinFile({ hash, size, name, ext }))} aria-label={`Download ${name}${ext}`}>
      <IoAttachSharp className="icon-sm" />
      {name}{ext}
    </button>
  )
}

export default BulletinFileLink