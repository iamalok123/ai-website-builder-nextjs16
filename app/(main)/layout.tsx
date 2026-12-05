import React from 'react'

const layout = ({
    children,
}: Readonly<{
    children: React.ReactNode
}>) => {
    return (
        <div className='min-h-screen bg-black'>
            {children}
        </div>
    )
}

export default layout