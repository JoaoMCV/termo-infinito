fileIn = open("br-utf8.txt", "r")
fileOut = open("termoDicio.txt", "w")
for line in fileIn:
    if len(line) == 6:
        fileOut.write(line)
fileIn.close()
fileOut.close()
