const AssetSelect = ({ label, options, selectedOption, onChange, disabled }: { label: string; options: { value: string; label?: string }[]; selectedOption: string; onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void; disabled?: boolean }) => {
  return (
    <div className="flex flex-row items-center gap-2">
      <label className="label">{label}</label>
      <select
        id={label}
        name={label}
        className="w-96 px-3 py-2 border rounded-lg appearance-none block input-color input-hover focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
        value={selectedOption}
        onChange={onChange}
        disabled={disabled}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}

export default AssetSelect